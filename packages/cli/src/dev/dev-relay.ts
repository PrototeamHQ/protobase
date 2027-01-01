import { randomBytes } from 'node:crypto'
import type { ProtobaseConfig } from '@protobase/config'
import { checkRelayOptions, defaultRelaySocketUrl, type RelayApp } from '@protobase/server'
import { appRelayChannels } from '@protobase/server/internal/project'
import { relayAppEntry } from '../relay/app-entry'
import { changesBinary } from './changes-binary'
import { prepareChangesDatabase, startDevChanges, type DevChanges } from './dev-changes'
import { realtimeBinary } from './realtime-binary'
import { devRelayPortVariable } from './relay-forward'
import { relayUrl, startRelay, type RelayProcess } from './relay-process'
import { ServiceRunFailed } from './service-process'

type RunningRelay = { apps: string; url: string; relay: RelayProcess }
// The changes service for one app and database, or why there is none, such as a database that cannot be followed;
// `ended` once the service ended by itself.
type RunningChanges = { key: string; service?: DevChanges; unready?: string; ended?: true }

// The relay and changes service protobase dev runs, the services whose slot it still has to drop, and the queue their
// starts and stops take one at a time.
type DevRelay = { running?: RunningRelay; changes?: RunningChanges; releasing: Set<DevChanges>; queue: Promise<unknown> }

// On globalThis: the dev server's entry module is evaluated again on every edit, the relay runs across them. The keys
// are made once, so a relay started again after an edit takes the same ones.
const store = globalThis as { __protobaseDevRelay?: DevRelay; __protobaseDevRelayKeys?: { apiKey: string; ticketKey: string; presenceKey: string } }

const devRelay = () => (store.__protobaseDevRelay ??= { releasing: new Set(), queue: Promise.resolve() })

// Runs `step` once every start and stop asked for before it is done, so an edit made while the relay starts never
// starts a second one beside it. The step's error reaches its own caller; the queue only waits for it to settle.
const inTurn = <T>(step: (state: DevRelay) => Promise<T>) => {
  const state = devRelay()
  const result = state.queue.then(() => step(state))
  state.queue = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

// The limits the relay requires of every app, roomy for one developer: a ticket lists at most 200 channels, as the app's
// ticket route caps it, and a command of the app may hold a large batch of changes, such as an import's.
const devLimits = { connections: 1000, channels_per_ticket: 200, request_bytes: 1024 * 1024 }

// The app's id on the relay protobase dev runs for an app without `realtime.relay`.
const devApp = 'app'

// The id the relay's apps file gives protobase dev's changes service.
const devChangesId = 'dev'

const devKey = () => randomBytes(32).toString('base64url')
const devKeys = () => (store.__protobaseDevRelayKeys ??= { apiKey: devKey(), ticketKey: devKey(), presenceKey: devKey() })

const stopRunning = async (state: DevRelay) => {
  const running = state.running
  state.running = undefined
  await running?.relay.stop()
}

// Stops the changes service, and keeps trying to drop its slot while a connection still holds it. The slot is among
// those to drop while the service stops, so a stop that fails leaves it to the last try (`releaseLast`).
const stopChanges = async (state: DevRelay) => {
  const service = state.changes?.service
  state.changes = undefined
  if (!service) return
  state.releasing.add(service)
  if (await service.stop()) state.releasing.delete(service)
  else tryRelease(state, service, releaseTries)
}

// The relay for the apps file `apps`: the running one when it serves that file, otherwise a new one in place of it.
const relayFor = async (state: DevRelay, apps: string) => {
  if (state.running?.apps === apps) return state.running
  await stopRunning(state)
  const port = Number(process.env[devRelayPortVariable])
  if (!port) throw new Error(`${devRelayPortVariable} is not set: the relay of protobase dev listens on the port its server picked`)
  const binary = await realtimeBinary()
  const running: RunningRelay = { apps, url: relayUrl(port), relay: await startRelay(binary, port, JSON.parse(apps), (code) => relayEnded(state, running, code)) }
  state.running = running
  return running
}

const relayEnded = (state: DevRelay, ended: RunningRelay, code: number | null) => {
  if (state.running === ended) state.running = undefined
  process.stderr.write(`error: the relay of protobase dev ended (exit code ${code}); save a file of the project to start it again\n`)
}

/**
 * The changes service for `input`: the running one when it follows that app and database, otherwise a new one in place
 * of it, or of one that ended, or none while the database cannot be followed (`prepareChangesDatabase`) or
 * protobase-changes cannot apply its schema to it. Without one, each load checks again, so a database set up meanwhile
 * is followed from the next save.
 */
const changesFor = async (state: DevRelay, input: { app: string; ticketKey: string; databaseUrl: string }) => {
  const key = JSON.stringify(input)
  const before = state.changes?.key === key ? state.changes : undefined
  if (before?.service && !before.ended) return before.service
  if (!before) await stopChanges(state)
  const running: RunningChanges = { key }
  state.changes = running
  const prepared = await prepareChangesDatabase(input.databaseUrl)
  if ('unready' in prepared) return notFollowed(running, before, `the database cannot be followed: ${prepared.unready}`)
  const binary = await changesBinary()
  // What a failed `--migrate` wrote, or undefined once the service runs.
  const refused = await startDevChanges(binary, { ...input, slot: prepared.slot }, (code) => changesEnded(state, running, code)).then(
    (service): string | undefined => {
      running.service = service
      return
    },
    (error: unknown) => {
      if (error instanceof ServiceRunFailed) return error.output || `protobase-changes --migrate exited with ${error.code}`
      throw error
    },
  )
  if (refused !== undefined) return notFollowed(running, before, `protobase-changes could not apply its schema to the database: ${refused}`)
  return running.service
}

// Says why the database gets no changes service, once while the reason stays the same.
const notFollowed = (running: RunningChanges, before: RunningChanges | undefined, reason: string) => {
  running.unready = reason
  if (before?.unready !== reason) process.stderr.write(`protobase dev runs no changes service, as ${reason}. Pages read what they show again every 30 seconds instead of at once.\n`)
  return undefined
}

// A service that ended by itself is marked so at once, so a load queued meanwhile starts another in its place rather
// than naming it to the relay, and its slot is dropped, so the database keeps no WAL for it.
const changesEnded = (state: DevRelay, ended: RunningChanges, code: number | null) => {
  process.stderr.write(`error: the changes service of protobase dev ended (exit code ${code}); save a file of the project to start it again\n`)
  ended.ended = true
  if (ended.service) releaseLater(state, ended.service, releaseTries)
}

// How often, and how far apart, protobase dev tries to drop the slot of a service that ended: Postgres holds a slot for
// a connection cut off until it notices, after wal_sender_timeout, a minute by default.
const releaseTries = 24
const releaseRetryMs = 5_000

const slotLeft = (slot: string) => process.stderr.write(`error: protobase dev could not drop the replication slot ${slot} of its changes service; drop it with select pg_drop_replication_slot('${slot}') so the database keeps no WAL for it\n`)

// Drops the slot of `ended`, unless a service started since follows the database through it: true once it is gone or
// that service's, or once a stop took the drop over.
const release = async (state: DevRelay, ended: DevChanges) => {
  if (!state.releasing.has(ended)) return true
  const current = state.changes
  const gone = (current?.service?.slot === ended.slot && !current.ended) || (await ended.release())
  if (gone) state.releasing.delete(ended)
  return gone
}

// Drops the slot of `ended` in turn with starts and stops, and again while a connection holds it; `stopDevRelay` makes
// the last try.
const releaseLater = (state: DevRelay, ended: DevChanges, tries: number) => {
  state.releasing.add(ended)
  tryRelease(state, ended, tries)
}

// One try at the slot of `ended`, and another later while a connection holds it: a try once a stop took the slot over
// does nothing, and schedules none.
const tryRelease = (state: DevRelay, ended: DevChanges, tries: number) => {
  const failed = () => {
    state.releasing.delete(ended)
    slotLeft(ended.slot)
  }
  void inTurn((state) => release(state, ended)).then((gone) => {
    if (gone) return
    if (tries > 1) setTimeout(() => tryRelease(state, ended, tries - 1), releaseRetryMs).unref()
    else failed()
  }, failed)
}

// How long protobase dev waits, when it stops, for Postgres to let go of the slots it still has to drop.
const lastTries = 10
const lastRetryMs = 200

// The last try at the slots protobase dev still has to drop, as it stops: it says which are left to the developer. A
// try that fails leaves its slot to the developer too, and its error reaches the stop once every slot had its try.
const releaseLast = async (state: DevRelay) => {
  const failures: unknown[] = []
  for (const ended of state.releasing) {
    state.releasing.delete(ended)
    const gone = await lastRelease(ended).catch((error: unknown) => {
      failures.push(error)
      return false
    })
    if (!gone) slotLeft(ended.slot)
  }
  if (failures.length === 1) throw failures[0]
  if (failures.length > 1) throw new AggregateError(failures, 'protobase dev could not drop the replication slots of its changes service')
}

const lastRelease = async (ended: DevChanges) => {
  let gone = await ended.release()
  for (let tries = 1; !gone && tries < lastTries; tries++) {
    await new Promise((resolve) => setTimeout(resolve, lastRetryMs))
    gone = await ended.release()
  }
  return gone
}

/**
 * The config with a relay of its own for an app the relay serves (`appRelayChannels`) whose `realtime.relay` names no
 * relay `url`, such as with `RELAY_URL` unset or without `realtime.relay` at all: protobase dev runs the relay from the
 * pinned Protobase Realtime release (`realtimeBinary`) for the app at `devUrl`, with keys it makes unless the config
 * sets them, the presence key too, and gives the app its address and keys; its apps file declares the events of `app`'s
 * typing conversation pages too. Beside it, it runs protobase-changes from its pinned release (`changesBinary`) on the
 * database at `databaseUrl`, when that database can be followed, and names it as the app's changes service, which live
 * queries register with. Both start on the first load that needs them and again when an edit changes what they
 * serve; a config whose relay has a `url`, or an app the relay cannot serve, stops them.
 */
export const withDevRelay = async <Config extends Pick<ProtobaseConfig, 'realtime'>>(config: Config, devUrl: string, app: RelayApp, databaseUrl: string): Promise<Config> => {
  const declared = config.realtime?.relay
  const channels = appRelayChannels(declared, app)
  if (declared?.url || !channels) {
    await stopDevRelay()
    return config
  }
  const relay = declared ?? {}
  // The dev server passes only the default path to its relay (relay-forward.ts); a URL is the developer's to serve.
  if (relay.socketUrl?.startsWith('/') && relay.socketUrl !== defaultRelaySocketUrl) throw new Error(`realtime.relay.socketUrl must be ${defaultRelaySocketUrl} or a URL with the relay protobase dev runs, which its dev server serves at ${defaultRelaySocketUrl} only, not ${JSON.stringify(relay.socketUrl)}`)
  const keys = devKeys()
  // Checked before the relay reads them, so a wrong app id stops here rather than in the relay's apps file; the url
  // checked is the dev server's, which the relay's own replaces once it runs.
  const options = checkRelayOptions({
    ...relay,
    app: relay.app || devApp,
    channels,
    url: devUrl,
    apiKey: relay.apiKey || keys.apiKey,
    ticketKey: relay.ticketKey || keys.ticketKey,
    ...(relay.presence && { presence: { ...relay.presence, key: relay.presence.key || keys.presenceKey } }),
  })
  // One step, so a stop asked for meanwhile stops both or neither.
  const running = await inTurn(async (state) => {
    const changes = await changesFor(state, { app: options.app, ticketKey: options.ticketKey, databaseUrl })
    const entry = { ...relayAppEntry(options, { url: devUrl, views: app.views }), limits: devLimits, ...(changes && { changes: devChangesId }) }
    return relayFor(state, JSON.stringify({ apps: [entry], ...(changes && { changes: [{ id: devChangesId, url: changes.relayUrl, key_file: changes.keyFile }] }) }))
  })
  return { ...config, realtime: { ...config.realtime, relay: { ...options, url: running.url } } }
}

/**
 * Ends the relay and changes service protobase dev started, when the dev server closes, once a start under way has
 * finished, and makes the last try at the slots it still has to drop.
 */
export const stopDevRelay = () =>
  inTurn(async (state) => {
    await stopRunning(state)
    try {
      await stopChanges(state)
    } finally {
      await releaseLast(state)
    }
  })

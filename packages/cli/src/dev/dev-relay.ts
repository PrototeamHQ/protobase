import { randomBytes } from 'node:crypto'
import type { ProtobaseConfig } from '@protobase/config'
import { appRelayChannels, checkRelayOptions, defaultRelaySocketUrl, type RelayApp } from '@protobase/server'
import { relayAppEntry } from '../relay/app-entry'
import { changesBinary } from './changes-binary'
import { prepareChangesDatabase, startDevChanges, type DevChanges } from './dev-changes'
import { realtimeBinary } from './realtime-binary'
import { devRelayPortVariable } from './relay-forward'
import { relayUrl, startRelay, type RelayProcess } from './relay-process'
import { ServiceRunFailed } from './service-process'

type RunningRelay = { apps: string; url: string; relay: RelayProcess }
// The changes service for one app and database, or why there is none, such as a database that cannot be followed.
type RunningChanges = { key: string; service?: DevChanges; unready?: string }

// The relay and changes service protobase dev runs, and the queue their starts and stops take one at a time.
type DevRelay = { running?: RunningRelay; changes?: RunningChanges; queue: Promise<unknown> }

// On globalThis: the dev server's entry module is evaluated again on every edit, the relay runs across them. The keys
// are made once, so a relay started again after an edit takes the same ones.
const store = globalThis as { __protobaseDevRelay?: DevRelay; __protobaseDevRelayKeys?: { apiKey: string; ticketKey: string; presenceKey: string } }

const devRelay = () => (store.__protobaseDevRelay ??= { queue: Promise.resolve() })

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

const stopChanges = async (state: DevRelay) => {
  const changes = state.changes
  state.changes = undefined
  await changes?.service?.stop()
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
 * of it, or none while the database cannot be followed (`prepareChangesDatabase`) or protobase-changes cannot apply its
 * schema to it. Without one, each load checks again, so a database set up meanwhile is followed from the next save.
 */
const changesFor = async (state: DevRelay, input: { app: string; ticketKey: string; databaseUrl: string }) => {
  const key = JSON.stringify(input)
  const before = state.changes?.key === key ? state.changes : undefined
  if (before?.service) return before.service
  if (!before) await stopChanges(state)
  const running: RunningChanges = { key }
  state.changes = running
  const unready = await prepareChangesDatabase(input.databaseUrl)
  if (unready) return notFollowed(running, before, `the database cannot be followed: ${unready}`)
  const binary = await changesBinary()
  // What a failed `--migrate` wrote, or undefined once the service runs.
  const refused = await startDevChanges(binary, input, (code) => changesEnded(state, running, code)).then(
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

// A service that ended by itself has its slot dropped before any start a later save asks for, so the database keeps
// no WAL for it; a service started since in its place holds the database's slot, which is then left to it.
const changesEnded = (state: DevRelay, ended: RunningChanges, code: number | null) => {
  process.stderr.write(`error: the changes service of protobase dev ended (exit code ${code}); save a file of the project to start it again\n`)
  const slot = ended.service?.slot
  void inTurn(async () => {
    if (state.changes !== ended) return
    state.changes = undefined
    await ended.service?.release()
  }).catch(() => process.stderr.write(`error: protobase dev could not drop the replication slot ${slot} of its changes service; drop it with select pg_drop_replication_slot('${slot}') so the database keeps no WAL for it\n`))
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

/** Ends the relay and changes service protobase dev started, when the dev server closes, once a start under way has finished. */
export const stopDevRelay = () =>
  inTurn(async (state) => {
    await stopRunning(state)
    await stopChanges(state)
  })

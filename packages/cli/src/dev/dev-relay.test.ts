import type { ProtobaseConfig } from '@protobase/config'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { f, resource } from '@protobase/schema'
import { prepareChangesDatabase, startDevChanges } from './dev-changes'
import { stopDevRelay, withDevRelay } from './dev-relay'
import { realtimeBinary } from './realtime-binary'
import { startRelay } from './relay-process'
import { ServiceRunFailed } from './service-process'

vi.mock('./realtime-binary', () => ({ realtimeBinary: vi.fn(async () => '/bin/relay') }))
vi.mock('./changes-binary', () => ({ changesBinary: vi.fn(async () => '/bin/changes') }))
vi.mock('./relay-process', async (actual) => ({ ...(await actual<typeof import('./relay-process')>()), startRelay: vi.fn() }))
vi.mock('./dev-changes', () => ({ prepareChangesDatabase: vi.fn(), startDevChanges: vi.fn() }))

const started = vi.mocked(startRelay)
const resolved = vi.mocked(realtimeBinary)
const stop = vi.fn(async () => undefined)
const prepared = vi.mocked(prepareChangesDatabase)
const changesStarted = vi.mocked(startDevChanges)
const changesRelease = vi.fn(async () => true)
// As the service's own stop, which drops its slot once it ended.
const changesStop = vi.fn(async () => changesRelease())
const slot = 'protobase_dev_app_12345678'
const devUrl = 'http://localhost:5173'
const databaseUrl = 'postgres://protobase@127.0.0.1:5432/app'
// The app's views and resources, none: the config declares its channels.
const none = { views: [], models: [], signIn: true }
// What the relay's apps file names the changes service protobase dev runs as.
const changesEntry = [{ id: 'dev', url: 'ws://127.0.0.1:4200/relay', key_file: '/tmp/relay.key' }]
const relay = { app: 'chat', channels: { conversations: {} } }
// As `url: env.RELAY_URL!` and the keys read with RELAY_URL and the keys unset.
const unset = { url: undefined!, apiKey: undefined!, ticketKey: undefined! }
const config = (fields: object = {}): ProtobaseConfig => ({ realtime: { relay: { ...unset, ...relay, ...fields } } })

describe('withDevRelay', () => {
  beforeEach(() => {
    // The port run.ts picks for the relay.
    vi.stubEnv('PROTOBASE_DEV_RELAY_PORT', '4100')
    started.mockResolvedValue({ stop })
    prepared.mockResolvedValue({ slot })
    changesStarted.mockResolvedValue({ relayUrl: changesEntry[0]!.url, keyFile: changesEntry[0]!.key_file, slot, stop: changesStop, release: changesRelease })
  })

  afterEach(async () => {
    vi.useRealTimers()
    await stopDevRelay()
    vi.clearAllMocks()
    vi.unstubAllEnvs()
  })

  it('starts no relay and resolves no binary for an app without realtime.relay, or one whose relay has a url', async () => {
    expect(await withDevRelay({}, devUrl, none, databaseUrl)).toEqual({})
    const own = config({ url: 'https://relay.example.com', apiKey: 'a'.repeat(32), ticketKey: 't'.repeat(32) })
    expect(await withDevRelay(own, devUrl, none, databaseUrl)).toBe(own)
    expect(started).not.toHaveBeenCalled()
    expect(resolved).not.toHaveBeenCalled()
  })

  it("starts the relay for the app at the dev server's origin and gives the app its address and keys", async () => {
    const served = await withDevRelay(config(), devUrl, none, databaseUrl)
    const options = served.realtime!.relay!
    expect(options).toMatchObject({ ...relay, url: 'http://127.0.0.1:4100' })
    expect(options.apiKey!.length).toBeGreaterThanOrEqual(32)
    expect(options.ticketKey!.length).toBeGreaterThanOrEqual(32)
    const entry = { id: 'chat', api_keys: [options.apiKey], ticket_keys: [options.ticketKey], origins: [devUrl], open_channels: { prefixes: ['sb:', 'sb-private:', 'sb-presence:'], bytes_per_second: 10485760 }, limits: { connections: 1000, channels_per_ticket: 200, request_bytes: 1048576 }, changes: 'dev' }
    expect(started).toHaveBeenCalledWith('/bin/relay', 4100, { apps: [entry], changes: changesEntry }, expect.any(Function))
    expect(changesStarted).toHaveBeenCalledWith('/bin/changes', { app: 'chat', ticketKey: options.ticketKey, databaseUrl, slot }, expect.any(Function))
  })

  it('runs the relay for an app with a live resource and no realtime.relay, with sign-in or for its visitors, under an id of its own', async () => {
    const notes = resource('notes').table('notes').fields({ id: f.integer(), body: f.text() }).primaryKey((r) => r.id)
    const served = await withDevRelay({} as ProtobaseConfig, devUrl, { views: [], models: [notes.live().toModel()], signIn: true }, databaseUrl)
    expect(served.realtime!.relay).toMatchObject({ app: 'app', channels: {}, url: 'http://127.0.0.1:4100' })
    expect(started.mock.calls[0]![2]).toMatchObject({ apps: [{ id: 'app', changes: 'dev' }], changes: changesEntry })
    const visitors = await withDevRelay({} as ProtobaseConfig, devUrl, { views: [], models: [notes.live().toModel()], signIn: false }, databaseUrl)
    expect(visitors.realtime!.relay).toMatchObject({ app: 'app', channels: {} })
    expect(stop).not.toHaveBeenCalled()
    await withDevRelay({}, devUrl, { views: [], models: [notes.toModel()], signIn: true }, databaseUrl)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(changesStop).toHaveBeenCalledTimes(1)
  })

  it('runs the relay without a changes service on a database it cannot follow, and says why once', async () => {
    const said = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    prepared.mockResolvedValue({ unready: 'its wal_level is replica, not logical' })
    await withDevRelay(config(), devUrl, none, databaseUrl)
    await withDevRelay(config(), devUrl, none, databaseUrl)
    expect(changesStarted).not.toHaveBeenCalled()
    expect(started.mock.calls[0]![2]).toEqual({ apps: [expect.not.objectContaining({ changes: expect.anything() })] })
    expect(said.mock.calls.filter(([text]) => String(text).includes('wal_level is replica'))).toHaveLength(1)
    said.mockRestore()
  })

  it('checks a database it could not follow again on the next load, and follows it once it can', async () => {
    const said = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    prepared.mockResolvedValueOnce({ unready: 'its wal_level is replica, not logical' })
    await withDevRelay(config(), devUrl, none, databaseUrl)
    await withDevRelay(config(), devUrl, none, databaseUrl)
    expect(prepared).toHaveBeenCalledTimes(2)
    expect(changesStarted).toHaveBeenCalledTimes(1)
    expect(started.mock.calls.at(-1)![2]).toMatchObject({ apps: [{ changes: 'dev' }], changes: changesEntry })
    said.mockRestore()
  })

  it('runs the relay without a changes service when protobase-changes cannot apply its schema, and says why once', async () => {
    const said = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    changesStarted.mockRejectedValue(new ServiceRunFailed(1, 'permission denied for schema changes', '/bin/changes --migrate'))
    const served = await withDevRelay(config(), devUrl, none, databaseUrl)
    await withDevRelay(config(), devUrl, none, databaseUrl)
    expect(served.realtime!.relay!.url).toBe('http://127.0.0.1:4100')
    expect(started.mock.calls[0]![2]).toEqual({ apps: [expect.not.objectContaining({ changes: expect.anything() })] })
    expect(said.mock.calls.filter(([text]) => String(text).includes('could not apply its schema to the database: permission denied for schema changes'))).toHaveLength(1)
    said.mockRestore()
  })

  it('drops the slot of a changes service that ended by itself, and starts a new one on the next load', async () => {
    const said = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    await withDevRelay(config(), devUrl, none, databaseUrl)
    const ended = changesStarted.mock.calls[0]![2]
    ended(1)
    await withDevRelay(config(), devUrl, none, databaseUrl)
    expect(changesRelease).toHaveBeenCalledTimes(1)
    expect(changesStarted).toHaveBeenCalledTimes(2)
    said.mockRestore()
  })

  it('starts a new changes service for a load queued before the one it ended in, rather than naming the ended one', async () => {
    const said = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    let resolveStart!: (relay: { stop: typeof stop }) => void
    started.mockReturnValueOnce(new Promise((resolve) => (resolveStart = resolve)))
    const first = withDevRelay(config(), devUrl, none, databaseUrl)
    const queued = withDevRelay(config(), devUrl, none, databaseUrl)
    await vi.waitFor(() => expect(started).toHaveBeenCalledTimes(1))
    changesStarted.mock.calls[0]![2](1)
    resolveStart({ stop })
    await Promise.all([first, queued])
    expect(changesStarted).toHaveBeenCalledTimes(2)
    said.mockRestore()
  })

  it('tries again to drop the slot of an ended service while a connection holds it', async () => {
    const said = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    await withDevRelay(config(), devUrl, none, databaseUrl)
    changesRelease.mockResolvedValueOnce(false)
    changesStarted.mock.calls[0]![2](1)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(changesRelease).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(changesRelease).toHaveBeenCalledTimes(2)
    said.mockRestore()
  })

  it('leaves the slot of an ended service to a service started since on the same database', async () => {
    const said = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    await withDevRelay(config(), devUrl, none, databaseUrl)
    changesRelease.mockResolvedValueOnce(false)
    changesStarted.mock.calls[0]![2](1)
    await withDevRelay(config(), devUrl, none, databaseUrl)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(changesStarted).toHaveBeenCalledTimes(2)
    expect(changesRelease).toHaveBeenCalledTimes(1)
    said.mockRestore()
  })

  it('tries the slot of an ended service once more when dev stops, and says how to drop it while a connection still holds it', async () => {
    const said = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    await withDevRelay(config(), devUrl, none, databaseUrl)
    changesRelease.mockResolvedValue(false)
    changesStarted.mock.calls[0]![2](1)
    const stopping = stopDevRelay()
    await vi.advanceTimersByTimeAsync(2_000)
    await stopping
    expect(changesRelease.mock.calls.length).toBeGreaterThan(2)
    expect(said.mock.calls.filter(([text]) => String(text).includes(`select pg_drop_replication_slot('${slot}')`))).toHaveLength(1)
    changesRelease.mockResolvedValue(true)
    said.mockRestore()
  })

  it('leaves the slot alone after a stop took it over, when a try scheduled before it comes due', async () => {
    const said = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    await withDevRelay(config(), devUrl, none, databaseUrl)
    changesRelease.mockResolvedValueOnce(false)
    changesStarted.mock.calls[0]![2](1)
    await stopDevRelay()
    expect(changesRelease).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(5_000)
    await stopDevRelay()
    expect(changesRelease).toHaveBeenCalledTimes(2)
    said.mockRestore()
  })

  it('still makes the last try at the slot of a service it could not stop', async () => {
    await withDevRelay(config(), devUrl, none, databaseUrl)
    changesStop.mockRejectedValueOnce(new Error('stop failed'))
    await expect(stopDevRelay()).rejects.toThrow('stop failed')
    expect(changesRelease).toHaveBeenCalledTimes(1)
  })

  it('names the slot whose last try failed before the error reaches the stop', async () => {
    const said = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    await withDevRelay(config(), devUrl, none, databaseUrl)
    changesStop.mockResolvedValueOnce(false)
    changesRelease.mockRejectedValueOnce(new Error('permission denied'))
    await expect(stopDevRelay()).rejects.toThrow('permission denied')
    expect(said.mock.calls.filter(([text]) => String(text).includes(`select pg_drop_replication_slot('${slot}')`))).toHaveLength(1)
    said.mockRestore()
  })

  it('tries every slot left when one try fails, and names each before the error reaches the stop', async () => {
    const said = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    await withDevRelay(config(), devUrl, none, databaseUrl)
    changesRelease.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('permission denied'))
    changesStarted.mock.calls[0]![2](1)
    const other = 'protobase_dev_other_87654321'
    const otherRelease = vi.fn(async () => false)
    changesStarted.mockResolvedValueOnce({ relayUrl: changesEntry[0]!.url, keyFile: changesEntry[0]!.key_file, slot: other, stop: otherRelease, release: otherRelease })
    await withDevRelay(config(), devUrl, none, databaseUrl)
    const stopping = expect(stopDevRelay()).rejects.toThrow('permission denied')
    await vi.advanceTimersByTimeAsync(2_000)
    await stopping
    expect(otherRelease.mock.calls.length).toBeGreaterThan(1)
    for (const left of [slot, other]) expect(said.mock.calls.filter(([text]) => String(text).includes(`select pg_drop_replication_slot('${left}')`))).toHaveLength(1)
    said.mockRestore()
  })

  it('drops the slot of a service it stopped once the connection that held it lets go', async () => {
    const said = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    await withDevRelay(config(), devUrl, none, databaseUrl)
    changesStop.mockResolvedValueOnce(false)
    await stopDevRelay()
    expect(changesRelease).toHaveBeenCalledTimes(1)
    expect(said.mock.calls.filter(([text]) => String(text).includes('pg_drop_replication_slot'))).toHaveLength(0)
    said.mockRestore()
  })

  it('takes the keys the config sets', async () => {
    const served = await withDevRelay(config({ apiKey: 'a'.repeat(32), ticketKey: 't'.repeat(32) }), devUrl, none, databaseUrl)
    expect(served.realtime!.relay).toMatchObject({ apiKey: 'a'.repeat(32), ticketKey: 't'.repeat(32) })
  })

  it('makes a presence key when the config sets none, and keeps one it sets', async () => {
    const presence = { resource: 'presences', user: 'user_id', status: 'status', at: 'since' }
    const made = (await withDevRelay(config({ presence }), devUrl, none, databaseUrl)).realtime!.relay!.presence!
    expect(made.key!.length).toBeGreaterThanOrEqual(32)
    expect(started.mock.calls[0]![2]).toMatchObject({ apps: [{ presence: { url: `${devUrl}/api/relay/presence`, key: made.key } }] })
    const own = await withDevRelay(config({ presence: { ...presence, key: 'p'.repeat(32) } }), devUrl, none, databaseUrl)
    expect(own.realtime!.relay!.presence!.key).toBe('p'.repeat(32))
  })

  it('keeps the relay across reloads of the same app, and starts it again when its entry changes', async () => {
    const first = await withDevRelay(config(), devUrl, none, databaseUrl)
    const again = await withDevRelay(config({ channels: { rooms: {} } }), devUrl, none, databaseUrl)
    expect(again.realtime!.relay).toMatchObject({ apiKey: first.realtime!.relay!.apiKey, url: 'http://127.0.0.1:4100' })
    expect(started).toHaveBeenCalledTimes(1)
    await withDevRelay(config({ app: 'chat2' }), devUrl, none, databaseUrl)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(started).toHaveBeenCalledTimes(2)
  })

  it('stops the relay and changes service once the config drops realtime.relay', async () => {
    await withDevRelay(config(), devUrl, none, databaseUrl)
    await withDevRelay({}, devUrl, none, databaseUrl)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(changesStop).toHaveBeenCalledTimes(1)
  })

  it('starts one relay for an edit made while the relay starts, and starts again after it for a changed entry', async () => {
    const [first, again] = await Promise.all([withDevRelay(config(), devUrl, none, databaseUrl), withDevRelay(config(), devUrl, none, databaseUrl)])
    expect(again.realtime!.relay!.url).toBe(first.realtime!.relay!.url)
    expect(started).toHaveBeenCalledTimes(1)
    await Promise.all([withDevRelay(config({ app: 'chat2' }), devUrl, none, databaseUrl), withDevRelay(config({ app: 'chat3' }), devUrl, none, databaseUrl)])
    expect(started).toHaveBeenCalledTimes(3)
    expect(stop).toHaveBeenCalledTimes(2)
  })

  it('stops the relay a start under way produces when the dev server closes', async () => {
    let resolveStart!: (relay: { stop: typeof stop }) => void
    started.mockReturnValueOnce(new Promise((resolve) => (resolveStart = resolve)))
    const starting = withDevRelay(config(), devUrl, none, databaseUrl)
    const stopping = stopDevRelay()
    resolveStart({ stop })
    await Promise.all([starting, stopping])
    expect(stop).toHaveBeenCalledTimes(1)
    await stopDevRelay()
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('starts again after a start that failed', async () => {
    started.mockRejectedValueOnce(new Error('spawn failed'))
    await expect(withDevRelay(config(), devUrl, none, databaseUrl)).rejects.toThrow('spawn failed')
    await withDevRelay(config(), devUrl, none, databaseUrl)
    expect(started).toHaveBeenCalledTimes(2)
  })

  it('refuses an app id the relay would not take, before starting it', async () => {
    await expect(withDevRelay(config({ app: 'Chat App' }), devUrl, none, databaseUrl)).rejects.toThrow(/realtime.relay.app or PROTOBASE_REALTIME_RELAY_APP must be/)
    expect(started).not.toHaveBeenCalled()
  })

  it('refuses a socket path its dev server does not serve, and takes the default path or a URL', async () => {
    await expect(withDevRelay(config({ socketUrl: '/own/socket' }), devUrl, none, databaseUrl)).rejects.toThrow(/realtime.relay.socketUrl must be \/api\/realtime\/socket or a URL/)
    expect(started).not.toHaveBeenCalled()
    for (const socketUrl of ['/api/realtime/socket', 'ws://127.0.0.1:4100/socket']) expect((await withDevRelay(config({ socketUrl }), devUrl, none, databaseUrl)).realtime?.relay?.socketUrl).toBe(socketUrl)
  })
})

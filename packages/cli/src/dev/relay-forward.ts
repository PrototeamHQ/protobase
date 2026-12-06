/**
 * The relay's socket routes on the app's own address, as a reverse proxy in front of a hosted app serves them, at
 * `realtime.relay.socketUrl`'s default: protobase dev passes `/api/realtime/socket/` to the relay it runs, at its
 * `/socket/`, and `withDevRelay` refuses another `socketUrl` path.
 */
const relayPrefix = '/api/realtime'

export const isRelaySocketRequest = (url: string) => /^\/api\/realtime\/socket(\/|\?|$)/.test(url)

/** The relay's own path of a request `isRelaySocketRequest` takes. */
export const relayPath = (url: string) => url.slice(relayPrefix.length)

/** The port protobase dev runs the relay on, which run.ts picks once, so its server always knows where it is. */
export const devRelayPortVariable = 'PROTOBASE_DEV_RELAY_PORT'

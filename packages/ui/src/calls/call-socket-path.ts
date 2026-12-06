/**
 * The system path a call's socket is under: `systemPath` on `socketOrigin` when given, for a page whose HTTP requests a
 * view forwards but whose sockets go straight to the API's host (see `ClientOptions.socketOrigin`); `systemPath` itself
 * otherwise.
 */
export const callSocketSystemPath = (systemPath: string, socketOrigin?: string) =>
  socketOrigin ? `${socketOrigin}${new URL(systemPath, globalThis.location?.href ?? socketOrigin).pathname}` : systemPath

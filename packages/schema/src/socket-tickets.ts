/** Where the app gives a ticket that opens one function's socket as the caller, under its API's system path. */
export const socketTicketsPath = (systemPath: string, fn?: string) => `${systemPath}/socket-tickets${fn === undefined ? '' : `/${encodeURIComponent(fn)}`}`

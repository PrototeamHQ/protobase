/**
 * A request of the client's that failed on the network, before its answer came or while it was read: a `TypeError`
 * with the network's message, as the browser's own, whose stack is the code's that made the call, which the browser's
 * lacks; the browser's error is its cause. It names the request's method and path, never its query or body.
 */
export class FailedCall extends TypeError {
  constructor(
    readonly method: string,
    readonly path: string,
  ) {
    super()
    this.name = 'TypeError'
  }
}

const bodyReaders = ['arrayBuffer', 'blob', 'bytes', 'formData', 'json', 'text'] as const

/**
 * Makes, before the call, what its network failure throws, so its stack is the caller's. An abort is the caller's own
 * doing and anything but a `TypeError` is not the network's: both are thrown as they are.
 */
export const failedCallOn = (method: string, path: string) => {
  const failure = new FailedCall(method, path)
  return (cause: unknown): never => {
    if (!(cause instanceof TypeError)) throw cause
    failure.message = cause.message
    failure.cause = cause
    throw failure
  }
}

/** `response`, whose body readers throw what `failed` makes when the network fails while it is read. */
export const withFailingReaders = (response: Response, failed: (cause: unknown) => never) => {
  for (const reader of bodyReaders) {
    const read = response[reader]
    if (typeof read !== 'function') continue
    Object.defineProperty(response, reader, { value: () => (read as () => Promise<unknown>).call(response).catch(failed) })
  }
  return response
}

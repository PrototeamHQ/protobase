// The refusals that ended the client's own session, which the app handles by asking the person to sign in again
const ended = new WeakSet<object>()

/** Marks `error` as the refusal that ended the client's session: a 401 still refused once the token was refreshed. */
export const markSessionEnded = (error: object) => {
  ended.add(error)
  return error
}

/**
 * Whether `error` is the refusal that ended the session of the client that made the call, which signed the person out;
 * a 401 of another API, which signs nobody out, is not.
 */
export const isSessionEnded = (error: unknown) => typeof error === 'object' && error !== null && ended.has(error)

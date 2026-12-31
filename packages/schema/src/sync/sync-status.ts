/** Where the API says which resources' sync stopped. */
export const syncStatusPath = (systemPath: string) => `${systemPath}/sync-status`

/**
 * Why a sync stopped, for people: the source takes our `credentials` no more, lets us not read (`rights`), is
 * `silent`, answers with an `error`, lists far `fewer` records than are here, or something `other` is wrong with what
 * it answers.
 */
export type SyncStopCause = 'credentials' | 'rights' | 'silent' | 'error' | 'fewer' | 'other'

/** A resource whose sync stopped: since when, and why. */
export type StoppedSync = { resource: string; source: string; since: string; cause: SyncStopCause }

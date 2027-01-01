import type { SyncAsk, SyncPosition } from './request-types'

/** A person of the source who has an account here too. */
export type SyncUser = {
  /** The source's id of them. */
  id: string
  /** Their address, in lower case, which is the same on both sides. */
  email: string
  /** Their name there. */
  name?: string
  /** The app's id of them. */
  userId: string
}

/**
 * How the source lists its people, so that someone who has an account on both sides is the same person: a change they
 * made there is theirs in the history here, and one they made here can be sent as theirs.
 */
export type SyncPeople = {
  /** The list's path under the source's `url`. */
  path: string
  /** Asks for a page of the list. Without it the list is taken to be whole in one answer. */
  ask?: (at: Omit<SyncPosition, 'since'>) => SyncAsk
  /** Where the rows are in the answer. */
  rows: string
  /** Where the answer has the cursor of the next page. */
  cursor?: string
  /** Where the answer says whether more follows. */
  more?: string
  /** Where a row has the source's id of the person, as a record's `changedBy` names them. */
  id: string
  /** Where a row has their address. */
  email: string
  /** Where a row has their name. */
  name?: string
  /**
   * Whether `headers` signs a person's requests in as they themselves, with a token of their own. A 401 to one is then
   * about that person, whose change waits for them. Otherwise it is about the app, and stops the sync.
   */
  ownSignIn?: boolean
  /** The app's user ids by address, of those who have an account here. Default the accounts of the app's sign-in whose address is confirmed. */
  match?: (emails: readonly string[]) => Promise<Readonly<Record<string, string>>>
}

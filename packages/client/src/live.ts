/**
 * A record of a `.live()` resource that changed: its key, never its values. The key is empty when any record of the
 * resource may have changed, such as one live from others (`.live({ reads })`) on its poll.
 */
export type LiveChange = { resource: string; key: string; operation: 'create' | 'update' | 'delete' | 'undelete' }

export type LiveHandlers = {
  /** The records that changed, in commit order, of the live resources the caller may read. */
  onChanges: (changes: LiveChange[]) => void
  /**
   * Read everything shown again: changes went by unheard, such as while the connection was down, or the caller's
   * access changed (`live.refresh({ user })` on the server), so a read with `Prefer: live` gets new tokens.
   * Without it, a caller that only logs what changed, such as a backend's, hears no more than `onChanges`.
   */
  onResync?: () => void
}

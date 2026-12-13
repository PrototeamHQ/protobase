/** How many revocations of one live query in a row, each within `rejoinWindowMs` of the one before, rejoin at once. */
export const quickRejoins = 3
export const rejoinWindowMs = 60_000

/**
 * Whether a live query the relay ended as `revoked` joins again at once with a new read's token: the app's access rules
 * changed, or its session ended, which the new read tells. A query revoked again and again, as while a server of the
 * version before still gives tokens of the access the new one's `migrate` revoked, waits before it joins again: the
 * caller's own wait, `false` here, past `quickRejoins` revocations in a row.
 */
export const rejoinLimit = (now: () => number = Date.now) => {
  let last = -Infinity
  let count = 0
  return () => {
    const at = now()
    count = at - last < rejoinWindowMs ? count + 1 : 1
    last = at
    return count <= quickRejoins
  }
}

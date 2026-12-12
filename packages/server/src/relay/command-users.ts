/**
 * The most people one command lists. A user id is commonly up to 36 bytes, so a full list stays near 40 KB, under the
 * relay's request limit (64 KB by default), and a dispatch's job grows with its changes rather than with an audience.
 */
export const maxCommandUsers = 1000

/** The people in lists of at most `maxCommandUsers`, in order; none for no one. */
export const usersInGroups = (users: readonly string[]) => {
  const groups: string[][] = []
  for (let start = 0; start < users.length; start += maxCommandUsers) groups.push(users.slice(start, start + maxCommandUsers))
  return groups
}

import { useMembers } from '../../../people/use-members'

/** Reads the app's people for a members field. */
export const useMembersField = (search: string | undefined, ids: readonly string[]) => {
  const members = useMembers(search, ids)
  return { ...members, failed: members.isError }
}

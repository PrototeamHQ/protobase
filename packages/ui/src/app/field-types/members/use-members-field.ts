import { useOptionalAuth } from '../../../auth/auth-provider'
import { useMembers } from '../../../people/use-members'

/** Reads the app's people for a members field. */
export const useMembersField = (search?: string) => {
  const auth = useOptionalAuth()
  const members = useMembers(search)
  return { ...members, hasSignIn: Boolean(auth), failed: members.isError }
}

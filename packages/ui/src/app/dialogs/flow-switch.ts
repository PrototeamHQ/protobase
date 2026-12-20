import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useOptionalAuth } from '../../auth/auth-provider'

/**
 * A flow's switch step: the session works in the organization `id` from now on, as the organization switcher makes it,
 * and the app reads again everything it holds, its `/meta` included, for that organization, so the steps after it,
 * such as going to one of its records, find it, with no reload of the page. Without the app's own sign-in it throws.
 */
export const useSwitchOrganization = () => {
  const auth = useOptionalAuth()
  const queryClient = useQueryClient()
  return useCallback(
    async (id: unknown) => {
      if (!auth) throw new Error('Only the app\'s own sign-in switches the organization a person works in')
      if (typeof id !== 'string' && typeof id !== 'number') throw new Error('The flow names no organization to switch to')
      await auth.session.organizations.switchTo(String(id))
      await queryClient.invalidateQueries()
    },
    [auth, queryClient],
  )
}

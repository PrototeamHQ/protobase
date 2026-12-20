import { useEffect, useState } from 'react'
import { useOptionalAuth } from '../../../auth/auth-provider'
import { useSwitchOrganization } from '../../dialogs/flow-switch'
import { usePageParamValues } from '../page-params'

/** How a page that works in its address's organization stands: finding it, ready to draw, or not one of the person's. */
export type AddressOrganization = 'finding' | 'ready' | 'notMember'

/**
 * Switches the session, as the page opens, to the organization the page's parameter `param` names, by its id or slug,
 * when the person is a member of it and works in another, reading everything afresh; `notMember` when they are none.
 * Without the parameter, or without the app's own sign-in, the page draws as it is.
 */
export const useAddressOrganization = (param: string | undefined): AddressOrganization => {
  const auth = useOptionalAuth()
  const named = usePageParamValues()[param ?? '']
  const switchTo = useSwitchOrganization()
  const asked = param !== undefined && named !== undefined && named !== '' && auth !== undefined
  const [state, setState] = useState<AddressOrganization>(asked ? 'finding' : 'ready')
  useEffect(() => {
    if (!asked || !auth) return setState('ready')
    let current = true
    const find = async () => {
      const [mine, working] = await Promise.all([auth.session.organizations.list(), auth.session.organizations.current()])
      const found = mine.find((organization) => organization.id === named || organization.slug === named)
      if (!found) return 'notMember' as const
      if (working.organization?.id !== found.id) await switchTo(found.id)
      return 'ready' as const
    }
    void find().then((found) => current && setState(found))
    return () => {
      current = false
    }
  }, [asked, named])
  return state
}

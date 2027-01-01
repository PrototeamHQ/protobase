import type { Session } from '../types'

/** The organization a request works in, as the auth store writes its id, so only addresses shared there are in reach. */
export const activeOrganization = (session: Session) => {
  const id = session.organization?.id ?? session.tenant
  return id === undefined ? undefined : String(id)
}

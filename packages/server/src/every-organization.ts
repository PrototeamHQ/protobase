import { outsideClient } from './auth/token-session'
import type { Deps } from './deps'
import type { Entry } from './registry'
import { relatedRecords } from './role-related'
import type { ReadSession, Session } from './types'

/**
 * The session that reads `entry` in every organization, for someone whose global role is granted
 * `<resource>.read.all_organizations`; undefined for anyone else. It works in no organization and holds those global
 * roles alone, so a role someone holds as a member, which an organization's own admins give, never reaches past theirs.
 * An app or a token that acts for someone reads one organization, whatever its authenticator says of their roles.
 */
export const everyOrganizationSession = async (deps: Deps, entry: Entry, session: ReadSession): Promise<ReadSession | undefined> => {
  if (session.everyOrganization) return session
  const granted = deps.accessOptions.roles?.readsEveryOrganization?.(entry.name)
  if (!entry.model.tenant || !granted || !session.globalRoles || outsideClient(session) || session.accessToken) return
  const context = { model: entry.model, relatedRecords: relatedRecords(entry, deps.registry.find, { user: session.user }) }
  const grants = async (roles: string[]) => (await granted({ ...context, user: { id: session.user.id, roles } })) !== false
  // Asked of the roles at hand first, so only a holder's request reads which of them are global
  if (!(await grants(session.user.roles))) return
  const held = await session.globalRoles()
  const roles = session.user.roles.filter((role) => held.includes(role))
  if (!(await grants(roles))) return
  const { tenant: _tenant, organization: _organization, memberships: _memberships, globalRoles: _globalRoles, ...rest } = session
  return { ...rest, user: { ...session.user, roles }, everyOrganization: true }
}

/** The session without its way to read every organization, for reads that decide a write or stand in for one caller's grants. */
export const inOneOrganization = ({ globalRoles: _globalRoles, ...session }: Session): Session => session

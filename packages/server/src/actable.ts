import { where, type CheckedFilter } from '@protobase/schema'
import { actionProblem } from '@protobase/schema/internal'
import { badRequest } from './problem'
import type { Entry } from './registry'
import { andFilters, asFilter, ruleContext, type RequestAccess } from './request-access'

const writes = ['update', 'delete'] as const

export const requireAction = ({ model }: Entry, action: string) => {
  const message = actionProblem(model, action)
  if (message) throw badRequest('invalid-parameter', `Invalid parameter can: ${message}`, { errors: [{ parameter: 'can', message }] })
}

// Which records the caller may do it on, where this access reads them: a rule that needs the record cannot run on each.
const decisionOf = async (access: RequestAccess, action: string): Promise<boolean | CheckedFilter> => {
  const { entry, deps, session, resolved } = access
  const write = writes.find((name) => name === action)
  if (write) return resolved.operations[write] && !resolved.recordChecks.includes(write) && (resolved.rowFilter[write] ?? true)
  const { roles } = deps.accessOptions
  if (!roles || session.anonymous) return false
  const user = { id: session.user.id, roles: session.user.roles }
  const decision = await roles.can(`${entry.name}.${action}`)({ user, ...ruleContext(session, entry, deps), model: entry.model })
  return typeof decision === 'boolean' ? decision : asFilter(access, decision, action)
}

/**
 * This access with its reads narrowed to the records the caller may do `action` on, by the role it reads them with: a
 * write, or an action the resource declares. A record of no organization is in none a role could act in, so it is out: with
 * none open, an access on only what a rule opens of those reads nothing.
 */
export const actable = async (access: RequestAccess, action: string): Promise<RequestAccess> => {
  const { full, resolved, session } = access
  const decision = await decisionOf(access, action)
  // No row has a null key
  const none = asFilter(access, where.isNull(full.primaryKey[0]!), action)
  const allowed = decision === false ? none : decision === true ? undefined : decision
  const inOne = session.everyOrganization && full.tenant ? asFilter(access, where.present(full.tenant), action) : undefined
  const read = andFilters([resolved.rowFilter.read, allowed, inOne])
  const { withoutOrganization, ...rest } = resolved
  const onlyOfNone = withoutOrganization !== undefined && session.tenant === undefined
  return { ...access, resolved: { ...rest, ...(onlyOfNone && { withoutOrganization: none }), rowFilter: { ...resolved.rowFilter, ...(read && { read }) } } }
}

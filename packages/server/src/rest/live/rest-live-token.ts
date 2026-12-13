import type { Db } from '@protobase/query'
import type { Caller } from '../../api-keys/resolve-caller'
import type { ChangeCondition } from '../../live/token/change-condition'
import { liveTokenSeconds } from '../../live/token/live-subject'
import type { LiveSubject } from '../../live/token/live-token'
import type { LiveTokens } from '../../live/token/live-tokens'
import type { Entry } from '../../registry'
import type { Filter } from '../parse-filter'
import { filterCondition } from './filter-condition'
import { callerUnavailable, filterUnavailable, policyUnavailable, type LiveUnavailable } from './live-unavailable'
import { combinedCondition, constantsOf, joined, policyCondition, type Built } from './policy-condition'
import { policyClass, type PolicyTerm } from './policy-terms'
import { callerValues, tableSecurity } from './table-policies-sql'

type Classified = { name: string; permissive: boolean; term: PolicyTerm }

/**
 * What the caller sees of the table's rows, for a client to read what a change carries: its key's columns and the type
 * of each column the caller's role may select, by name, as the catalog names it, such as `int8` or `timestamptz`.
 */
export type LiveColumns = { key: string[]; columns: Record<string, string> }

/**
 * What a read's token is minted from, read as the app before the caller's settings apply; or why there is none, with
 * the table's columns once they were read.
 */
export type LivePlan = { entry: Entry; subject: LiveSubject; fields: string[]; columns: Awaited<ReturnType<typeof tableSecurity>>['columns']; rowSecurity: boolean; policies: Classified[]; shape: LiveColumns } | { unavailable: LiveUnavailable; shape?: LiveColumns }

const tableName = (entry: Entry) => `public.${entry.model.table.name}`
const regclassName = (entry: Entry) => `"public"."${entry.model.table.name.replaceAll('"', '""')}"`

/**
 * Whom the caller's token is for: a visitor for the publishable key alone, a person in the sign-in session their
 * access token names, or nobody for the secret key, which is the app's own.
 */
export const callerSubject = async (liveTokens: LiveTokens, caller: Caller, table: string): Promise<LiveSubject | { unavailable: LiveUnavailable }> => {
  if (caller.role === 'anon') return { anonymous: true, expiresAt: new Date(Date.now() + liveTokenSeconds * 1000) }
  if (caller.role === 'app') return { unavailable: callerUnavailable(table, 'the secret key is the app’s own, no one’s, and gets no live token', 'Read with the publishable key, and a person’s access token when someone is signed in.') }
  const session = caller.claims.session_id
  const subject = typeof session === 'string' && session !== '' ? await liveTokens.sessionSubject(String(caller.claims.sub), session) : undefined
  return subject ?? { unavailable: { ...callerUnavailable(table, 'the access token names no sign-in session that is still open', 'Sign in again.'), ended: true } }
}

/**
 * What a live token of the read needs, read as the app in its transaction: the columns the caller's role may select,
 * every one of the key among them, and the table's read policies for that role, each of class A. The first policy of
 * class B or C, in name order, is why there is no token.
 */
export const planLive = async (trx: Db, entry: Entry, subject: LiveSubject, role: string): Promise<LivePlan> => {
  const table = tableName(entry)
  const security = await tableSecurity(trx, regclassName(entry), role)
  const fields = [...security.columns].filter(([, column]) => column.selectable).map(([name]) => name)
  const key = entry.model.primaryKey.map((name) => entry.model.fields[name]!.column)
  if (!key.every((column) => fields.includes(column))) return { unavailable: callerUnavailable(table, `the ${role} role may not select every column of its key`, `Grant select on ${key.join(', ')} to ${role}.`) }
  const shape = { key, columns: Object.fromEntries(fields.map((name) => [name, security.columns.get(name)!.type])) }
  const policies: Classified[] = []
  for (const policy of security.rowSecurity ? security.policies : []) {
    const classified = await policyClass(policy.using)
    if (classified.class !== 'A') return { unavailable: policyUnavailable(table, policy.name, classified.class, classified.reason), shape }
    policies.push({ name: policy.name, permissive: policy.permissive, term: classified.term })
  }
  return { entry, subject, fields, columns: security.columns, rowSecurity: security.rowSecurity, policies, shape }
}

// A condition no row meets: its key's first column both null and not.
const nothing = (column: string): ChangeCondition => ({ and: [{ is_null: column }, { not: { is_null: column } }] })

const refusal = (built: Built) => (typeof built === 'object' && 'refused' in built ? built.refused : undefined)

/**
 * The token of the read, minted as the caller, after their settings apply, in the read's transaction: the policies'
 * caller values evaluated as the caller, the rows Postgres would let them see as one condition, the read's filters
 * added to it. Why there is none when a policy or filter has no form, or the token cannot be sealed.
 */
export const mintLive = async (trx: Db, plan: Exclude<LivePlan, { unavailable: LiveUnavailable }>, filters: readonly Filter[], liveTokens: LiveTokens): Promise<{ token: string } | { unavailable: LiveUnavailable }> => {
  const table = tableName(plan.entry)
  const values = await callerValues(trx, plan.policies.flatMap((policy) => constantsOf(policy.term)))
  const built = plan.policies.map((policy) => ({ policy, condition: policyCondition(policy.term, values, plan.columns) }))
  const refused = built.find(({ condition }) => refusal(condition))
  if (refused) return { unavailable: policyUnavailable(table, refused.policy.name, 'C', refusal(refused.condition)!) }
  const rows = plan.rowSecurity ? combinedCondition(built.filter(({ policy }) => policy.permissive).map(({ condition }) => condition), built.filter(({ policy }) => !policy.permissive).map(({ condition }) => condition)) : true
  const filtered = filterCondition(filters, plan.columns)
  if (refusal(filtered)) return { unavailable: filterUnavailable(table, refusal(filtered)!) }
  const where = joined([rows, filtered], 'and') as ChangeCondition | boolean
  const key = plan.entry.model.fields[plan.entry.model.primaryKey[0]!]!.column
  const token = await liveTokens.sealRows(trx, plan.subject, { resource: plan.entry.model.table.name, ...(where !== true && { where: where === false ? nothing(key) : where }), fields: plan.fields })
  if (token) return { token }
  return { unavailable: callerUnavailable(table, 'the app gives no live token now: the changes service has not made changes.revocations, the app’s migrate had not recorded the live tokens’ access id when the server started, or the token would be longer than 3,000 bytes', 'Run the changes service’s --migrate and the app’s migrate, then start the server again, or follow fewer rows with a narrower filter.') }
}

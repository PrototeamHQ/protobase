import { sql } from 'kysely'
import { inKeyQuery, keyQuery, type Db, type ScopedDb } from '@protobase/query'
import type { KeyValue, ResolveOptions } from '@protobase/schema'
import { parseCapability } from '@protobase/schema/internal'
import type { ResolvedNames } from '../better-auth/names/resolve-names'
import { forbidden } from '../problem'
import type { Entry, Registry } from '../registry'
import type { Session } from '../types'
import { grantPath, targetKey } from './path'
import { alias, branch, grantMatch, primary } from './predicate'

export type FunctionAccess = ResolveOptions & { findResource?: Registry['find']; grantNames?: ResolvedNames }

// A configured subscription calls as the app. A request never supplies this authority.
export type TargetAccess = FunctionAccess & { delivery?: { tenant?: KeyValue } }

/** One projection for the rows of a page, or the one locked row just before a function runs. */
export const actionRows = async (db: Db, access: TargetAccess, session: Session, entry: Entry, keys: KeyValue[][], actions: string[], lock = false) => {
  if (!access.findResource || !keys.length) return []
  if (!access.delivery && (!session.organization || session.anonymous || !access.grantNames)) return []
  const path = grantPath(entry, access.findResource)
  const { tables, conditions } = branch(path, access.delivery ? access.delivery.tenant : session.organization!.id)
  const fields = primary(entry, alias(path.length - 1))
  // Lock root to leaf. Serialize target writers while allowing foreign key checks on child inserts.
  const locks = lock ? path.map((_, i) => i === path.length - 1 ? sql`for no key update of ${sql.id(alias(i))}` : sql`for share of ${sql.id(alias(i))}`) : []
  const tuples = keys.map((key) => sql`(${sql.join(key)})`)
  // Ask the same role rule as a row read. Its record predicate can use the ancestry already joined here.
  const recordFilter = (action: string) => inKeyQuery(entry.model.primaryKey[0]!, () => grantMatch(path, access.grantNames!, session, action, lock))
  const allowed = await Promise.all(actions.map(async (action) => {
    if (access.delivery) return sql`true`
    const can = access.roles!.can(`${entry.name}.${action}`)
    const decision = await can({ user: session.user, model: entry.model, organization: session.organization, recordFilter })
    if (typeof decision === 'object') return keyQuery(decision)?.predicate(true) ?? sql`false`
    return decision === true ? sql`true` : sql`false`
  }))
  const rows = await sql<{ key: KeyValue[]; allowed: boolean[] }>`select jsonb_build_array(${sql.join(fields.map((field, i) => entry.keyTypes[i] === 'bigint' ? sql`${field}::text` : field))}) as key,
      array[${sql.join(allowed)}] as allowed from ${sql.join(tables)}
    where (${sql.join(fields)}) in (${sql.join(tuples)}) ${conditions.length ? sql`and ${sql.join(conditions, sql` and `)}` : sql``}
    ${locks.length ? sql.join(locks, sql` `) : sql``}`.execute(db)
  return rows.rows
}

export const onTarget = (access: TargetAccess | undefined, session: Session, capability: string, key: unknown, db: ScopedDb, run: (db: ScopedDb) => Promise<Response>) => {
  const { name, action } = parseCapability(capability)
  const entry = access?.findResource?.(name)
  if (!access || !entry?.model.recordGrants?.actions.includes(action)) throw forbidden('function-forbidden', 'This call needs a record target')
  const parts = targetKey(entry, key)
  return db.transaction().execute(async (transaction) => {
    const scoped = transaction as unknown as ScopedDb
    const [row] = await actionRows(scoped, access, session, entry, [parts], [action], true)
    if (!row?.allowed[0]) throw forbidden('function-forbidden', 'You may not run this action on this record')
    return run(scoped)
  })
}

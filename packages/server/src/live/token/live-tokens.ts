import { sql } from 'kysely'
import { sameRowFilter, type Db, type Scope } from '@protobase/query'
import type { CheckedFilter, ResourceModel } from '@protobase/schema'
import type { Session } from '../../types'
import { revocationsTableExists } from '../../relay/session-revocations-sql'
import { changeCondition, type KeyTypesOf } from './change-condition'
import { liveTokenKey } from './live-key'
import { liveSubject, sessionSubject } from './live-subject'
import { sealLiveToken, type LiveRead, type LiveSubject } from './live-token'

// The read's table as the change stream names it: `schema.table` outside the public schema; undefined for a name with a
// dot, which the stream never takes, since it could name another table too.
const changeResource = ({ table }: ResourceModel) => {
  if (table.name.includes('.') || table.schema?.includes('.')) return
  return table.schema && table.schema !== 'public' ? `${table.schema}.${table.name}` : table.name
}

/**
 * The columns of `fields` as the change stream names them: each field's own column, by which the stream projects a
 * changed row. A lookup field has no column, so it never comes with a change.
 */
export const streamedColumns = (model: ResourceModel, fields: readonly string[]) =>
  fields.flatMap((name) => {
    const field = model.fields[name]
    return field && !field.lookup && !field.reader ? [field.column] : []
  })

/**
 * What a read gave a live token for: the query's model and scope, the caller's filter and the fields it returned,
 * `stored`, the fields its readers need, kept separate from the columns a token may stream, and
 * `every`, to hear at most once per that many milliseconds, the latest change of each row by the model's key.
 */
export type LiveTokenRead = { model: ResourceModel; scope: Scope; filter?: CheckedFilter; fields: string[]; stored?: string[]; every?: number }

export type LiveTokens = {
  /** Whom a token would be for, before the read's transaction opens; undefined when the caller gets none. */
  subject: (session: Session) => Promise<LiveSubject | undefined>
  /**
   * The token for the read, in its REPEATABLE READ transaction; undefined when it cannot be made or is too long,
   * while `changes.revocations` is missing, where no sign-out would be recorded to end it, and without the access id
   * this server read as it started, whose revocation would end it.
   */
  seal: (trx: Db, subject: LiveSubject, read: LiveTokenRead) => Promise<string | undefined>
  /**
   * A token of rows already written as one change stream subscription, `resource` with `where`, and `every` with its key
   * columns `key` as `seal` gives them, and the `fields` the subscriber may get, in the read's REPEATABLE READ
   * transaction; undefined as for `seal`.
   */
  sealRows: (trx: Db, subject: LiveSubject, read: LiveRead['subs'][number] & { fields: string[] }) => Promise<string | undefined>
  /** Whom a token would be for, of a person's sign-in session `session`; undefined once it has ended. */
  sessionSubject: (user: string, session: string) => Promise<LiveSubject | undefined>
}

/**
 * Live tokens sealed with the key derived from the relay's ticket key, for the app the relay knows as `app`, each
 * carrying `access`, the database's access id (`readLiveAccess`), which a release that changes the config code revokes;
 * none without it.
 * `keyTypesOf` gives the key types of a resource a relation points at, which its conditions compare by.
 */
export const liveTokens = (options: { app: string; ticketKey: string; access: string | undefined; sessionEnd: (id: string) => Promise<Date | undefined>; keyTypesOf: KeyTypesOf }): LiveTokens => {
  const key = liveTokenKey(options.ticketKey)
  const sealRows: LiveTokens['sealRows'] = async (trx, subject, { fields, ...sub }) => {
    if (options.access === undefined) return
    const { rows } = await sql<{ snapshot: string; revocable: boolean }>`select pg_current_snapshot()::text as snapshot, ${sql.raw(revocationsTableExists)} as revocable`.execute(trx)
    if (!rows[0]!.revocable) return
    const claims = { subs: [sub], fields, snapshot: rows[0]!.snapshot, access: options.access }
    return sealLiveToken(await key, options.app, claims, subject)
  }
  return {
    subject: (session) => liveSubject(session, options.sessionEnd),
    sessionSubject: (user, session) => sessionSubject(user, session, options.sessionEnd),
    seal: async (trx, subject, read) => {
      const resource = changeResource(read.model)
      if (!resource) return
      const filter = await sameRowFilter(trx, read.model, read.scope, read.filter, read.stored ?? read.fields)
      if (filter === false) return
      const where = filter && changeCondition(filter, options.keyTypesOf)
      if (filter && !where) return
      const bundle = read.every && { every: read.every, key: read.model.primaryKey.map((name) => read.model.fields[name]!.column) }
      return sealRows(trx, subject, { resource, ...(where && { where }), ...bundle, fields: streamedColumns(read.model, read.fields) })
    },
    sealRows,
  }
}

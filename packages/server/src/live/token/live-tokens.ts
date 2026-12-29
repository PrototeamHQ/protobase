import { sql } from 'kysely'
import { sameRowFilter, type Db, type Scope } from '@protobase/query'
import type { CheckedFilter, ResourceModel } from '@protobase/schema'
import type { ResolvedNames } from '../../better-auth/names/resolve-names'
import { revoked } from '../../better-auth/token-standing'
import type { Session } from '../../types'
import { revocationsTableExists } from '../../relay/session-revocations-sql'
import { changeCondition, type KeyTypesOf } from './change-condition'
import { liveTokenKey } from './live-key'
import { liveSubject, sessionSubject } from './live-subject'
import { sealLiveToken, type LiveRead, type LiveSubject } from './live-token'

// Authentication can precede the removal, or still see a cached membership. Refuse that read in the
// same snapshot that resolved the keys, before handing out a fresh token or returning its rows.
const memberAccess = (store: ResolvedNames, subject: Extract<LiveSubject, { user: string }>, config: string) => {
  const revision = store.table('token_revision')
  const member = store.tables.member
  const joined = member && subject.organization !== undefined
    ? sql`exists (select from ${member} m where m.${member.columns.user_id} = ${subject.user} and m.${member.columns.organization_id} = ${subject.organization})`
    : sql`true`
  return sql`, ${joined} as joined, (select a.id || ':' || coalesce(r.live_rev, 0) || ':' || ${subject.user}::text
    from relay.live_access a left join ${revision} r on r.id = ${subject.user} where a.id = ${config}) as access`
}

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
export const liveTokens = (options: { app: string; ticketKey: string; access: string | undefined; members?: ResolvedNames; sessionEnd: (id: string) => Promise<Date | undefined>; keyTypesOf: KeyTypesOf }): LiveTokens => {
  const key = liveTokenKey(options.ticketKey)
  const sealRows: LiveTokens['sealRows'] = async (trx, subject, { fields, ...sub }) => {
    if (options.access === undefined) return
    // Match the revision to the snapshot that resolved parent keys. A process still serving an old config
    // must never mint an access id for a revision raised after the config was revoked.
    const store = 'user' in subject && options.members
    const grant = store && 'user' in subject ? memberAccess(store, subject, options.access) : sql``
    const { rows } = await sql<{ snapshot: string; revocable: boolean; access?: string; joined?: boolean }>`select pg_current_snapshot()::text as snapshot, ${sql.raw(revocationsTableExists)} as revocable${grant}`.execute(trx)
    const access = store ? rows[0]!.access : options.access
    if (!rows[0]!.revocable) return
    if (rows[0]!.joined === false) throw revoked()
    if (!access) return
    const claims = { subs: [sub], fields, snapshot: rows[0]!.snapshot, access }
    return sealLiveToken(await key, options.app, claims, subject)
  }
  return {
    subject: async (session) => {
      const subject = await liveSubject(session, options.sessionEnd)
      // Only a member's session carries an organization role. A global role can enter without membership.
      if (subject && 'user' in subject && session.organization?.role) subject.organization = String(session.organization.id)
      return subject
    },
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

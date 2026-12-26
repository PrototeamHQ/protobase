import { sql } from 'kysely'
import type { StoreSql } from '../store/store-sql'
import type { DeletedOrganization } from './organization-revocations'
import { revocationRoutine, revocationTriggers } from './revocation-names'

/** The highest revision of a user's entries, or of one session's: a token issued at a lower one is refused. */
export type RevokedAt = { key: string; rev: number }

/**
 * What one read of the revocations gives: the highest revision of each user's entries for all their tokens, and of each
 * session's, and when each deleted organization went, and whether the user table's trigger stands, without which a role
 * change or a ban writes no entry. `whole` when it read the whole table, else only the entries committed since the read
 * whose `snapshot` it was given; `snapshot` is its own, for the next.
 */
export type RevocationsRead = { userTrigger: boolean; users: RevokedAt[]; sessions: RevokedAt[]; organizations: DeletedOrganization[]; whole: boolean; snapshot: string }

/** The last role or membership revision, independent of ordinary sign-outs. */
export const deviceAccessRevision = (store: StoreSql, userId: string) => {
  const revision = store.table('token_revision')
  return sql`(select ${revision.columns.access_rev}::text from ${revision} where id = ${userId})`
}

/** The security generation a device decision must still match. */
export const deviceSecurity = (store: StoreSql, userId: string) => {
  const revision = store.table('token_revision')
  return sql`(select ${revision.columns.security} from ${revision} where id = ${userId})`
}

/**
 * The user's revision, 0 before their first revocation: a token's `rev` claim, read before the rows it is made of. A
 * revocation raises it under a row lock it keeps until it commits, so it reads the last one committed: one still open
 * then raises it past the token's, which its entry then refuses.
 */
export const userRevision = async (store: StoreSql, userId: string) => {
  const revision = store.table('token_revision')
  const { rows } = await sql<{ rev: string }>`select coalesce((select ${revision.columns.rev} from ${revision} where id = ${userId}), 0) as rev`.execute(store.db)
  return Number(rows[0]!.rev)
}

/**
 * Reads the entries the table keeps, grouped in the database to the highest revision of each user and of each session,
 * and to the latest deletion of each organization, when the cleanup first saw it or else now, in one round trip. Given
 * `since`, the snapshot of an earlier read, it reads only the entries of transactions that snapshot did not see, from
 * the index on their transaction: those that committed since, however long they were open, so none is missed whatever
 * order their transactions began in. A database whose transactions are behind that snapshot, as one restored from a
 * backup, is read whole.
 */
export const readRevocations = async (store: StoreSql, since?: string): Promise<RevocationsRead> => {
  const revocation = store.table('token_revocation')
  const r = revocation.columns
  const user = store.table('user')
  const trigger = revocationRoutine(revocation.name, revocationTriggers.user)
  const before = since === undefined ? undefined : sql`${since}::pg_catalog.pg_snapshot`
  const newer = before ? sql`and ${r.transaction_id} >= pg_catalog.pg_snapshot_xmin(${before}) and not pg_catalog.pg_visible_in_snapshot(${r.transaction_id}, ${before})` : sql``
  const highest = (key: typeof r.user_id, sessions: boolean) =>
    sql`coalesce((select jsonb_agg(jsonb_build_array(highest.key, highest.rev) order by highest.key) from (select ${key} as key, max(${r.rev}) as rev from ${revocation}
      where ${r.user_id} is not null and ${r.session_id} is ${sessions ? sql`not null` : sql`null`} ${newer} group by ${key}) as highest), '[]'::jsonb)`
  const deleted = sql`coalesce((select jsonb_agg(jsonb_build_array(gone.key, gone.at) order by gone.key) from (select ${r.organization_id} as key,
      extract(epoch from max(coalesce(${r.visible_since}, pg_catalog.clock_timestamp())))::float8 as at from ${revocation} where ${r.organization_id} is not null ${newer} group by ${r.organization_id}) as gone), '[]'::jsonb)`
  const rewound = before ? sql`pg_catalog.pg_snapshot_xmax(pg_catalog.pg_current_snapshot()) < pg_catalog.pg_snapshot_xmax(${before})` : sql`false`
  const { rows } = await sql<{ userTrigger: boolean; users: [string, number][]; sessions: [string, number][]; organizations: [string, number][]; snapshot: string; rewound: boolean }>`select
      exists (select from pg_catalog.pg_trigger where tgrelid = pg_catalog.to_regclass(${String(user)}) and tgname = ${trigger} and tgenabled in ('O', 'A')) as "userTrigger",
      ${highest(r.user_id, false)} as users,
      ${highest(r.session_id, true)} as sessions,
      ${deleted} as organizations,
      pg_catalog.pg_current_snapshot()::text as snapshot,
      ${rewound} as rewound`.execute(store.db)
  const row = rows[0]!
  if (row.rewound) return readRevocations(store)
  const pairs = (list: [string, number][]) => list.map(([key, rev]) => ({ key, rev }))
  return {
    userTrigger: row.userTrigger,
    users: pairs(row.users),
    sessions: pairs(row.sessions),
    organizations: row.organizations.map(([key, deletedAt]) => ({ key, deletedAt })),
    whole: since === undefined,
    snapshot: row.snapshot,
  }
}

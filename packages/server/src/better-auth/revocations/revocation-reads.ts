import { sql } from 'kysely'
import type { StoreSql } from '../store/store-sql'
import type { DeletedOrganization } from './organization-revocations'
import { revocationRoutine, revocationTriggers } from './revocation-names'

/** The highest revision of a user's entries, or of one session's: a token issued at a lower one is refused. */
export type RevokedAt = { key: string; rev: number }

/**
 * What one read of the revocations gives: the highest revision of every user's entries for all their tokens, and of
 * every session's, and when each deleted organization went, over the whole table, and whether the user table's trigger
 * stands, without which a role change or a ban writes no entry.
 */
export type RevocationsRead = { userTrigger: boolean; users: RevokedAt[]; sessions: RevokedAt[]; organizations: DeletedOrganization[] }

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
 * Reads every entry the table keeps, grouped in the database to the highest revision of each user and of each session,
 * and to the latest deletion of each organization, when the cleanup first saw it or else now, in one round trip. No cursor: an entry is read on every read from when it commits until the cleanup deletes it, however
 * late it committed.
 */
export const readRevocations = async (store: StoreSql): Promise<RevocationsRead> => {
  const revocation = store.table('token_revocation')
  const r = revocation.columns
  const user = store.table('user')
  const trigger = revocationRoutine(revocation.name, revocationTriggers.user)
  const highest = (key: typeof r.user_id, sessions: boolean) =>
    sql`coalesce((select jsonb_agg(jsonb_build_array(highest.key, highest.rev) order by highest.key) from (select ${key} as key, max(${r.rev}) as rev from ${revocation}
      where ${r.user_id} is not null and ${r.session_id} is ${sessions ? sql`not null` : sql`null`} group by ${key}) as highest), '[]'::jsonb)`
  const deleted = sql`coalesce((select jsonb_agg(jsonb_build_array(gone.key, gone.at) order by gone.key) from (select ${r.organization_id} as key,
      extract(epoch from max(coalesce(${r.visible_since}, pg_catalog.clock_timestamp())))::float8 as at from ${revocation} where ${r.organization_id} is not null group by ${r.organization_id}) as gone), '[]'::jsonb)`
  const { rows } = await sql<{ userTrigger: boolean; users: [string, number][]; sessions: [string, number][]; organizations: [string, number][] }>`select
      exists (select from pg_catalog.pg_trigger where tgrelid = pg_catalog.to_regclass(${String(user)}) and tgname = ${trigger} and tgenabled in ('O', 'A')) as "userTrigger",
      ${highest(r.user_id, false)} as users,
      ${highest(r.session_id, true)} as sessions,
      ${deleted} as organizations`.execute(store.db)
  const row = rows[0]!
  const pairs = (list: [string, number][]) => list.map(([key, rev]) => ({ key, rev }))
  return { userTrigger: row.userTrigger, users: pairs(row.users), sessions: pairs(row.sessions), organizations: row.organizations.map(([key, deletedAt]) => ({ key, deletedAt })) }
}

import { sql } from 'kysely'
import type { StoreSql } from '../store/store-sql'
import { revocationRoutine, revocationTriggers } from './revocation-names'

/**
 * One token revocation: of one session, or with `sessionId` null of every token of the user, at `rev`, the user's
 * revision it raised; a token issued at a lower one is refused.
 */
export type Revocation = { id: number; userId: string; sessionId: string | null; rev: number; revokedAt: Date }

/**
 * What one read of the revocations gives: the entries since the read before, its time by the database's clock for the
 * next one (`at`), and whether the user table's trigger stands, without which a role change or a ban writes no entry.
 */
export type RevocationsRead = { userTrigger: boolean; at: string; entries: Revocation[] }

/** Where a read goes on from: the highest id read, and the time of the read before, which `at` gave. */
export type RevocationsCursor = { after: number; at?: string }

/**
 * How far before the read before a read also takes entries by their time, whatever their id. An entry takes both as its
 * transaction commits, so one with a lower id that commits after a read that saw a higher one is read the next time,
 * however long the reader waited, as long as its commit takes no longer than this after its trigger ran.
 */
export const lateCommitSeconds = 60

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
 * Reads the revocations after the id `after`, 0 for every one, and those written from `lateCommitSeconds` before the
 * read at `at`, in one round trip.
 */
export const readRevocations = async (store: StoreSql, { after, at }: RevocationsCursor): Promise<RevocationsRead> => {
  const revocation = store.table('token_revocation')
  const r = revocation.columns
  const user = store.table('user')
  const trigger = revocationRoutine(revocation.name, revocationTriggers.user)
  const interval = sql.raw(`interval '${lateCommitSeconds} seconds'`)
  const late = at === undefined ? sql`false` : sql`${r.revoked_at} > ${at}::timestamptz - ${interval}`
  const { rows } = await sql<{ userTrigger: boolean; at: string; entries: { id: number; userId: string; sessionId: string | null; rev: number; revokedAt: string }[] }>`select
      pg_catalog.statement_timestamp()::text as at,
      exists (select from pg_catalog.pg_trigger where tgrelid = pg_catalog.to_regclass(${String(user)}) and tgname = ${trigger} and tgenabled in ('O', 'A')) as "userTrigger",
      coalesce((select jsonb_agg(jsonb_build_object('id', id, 'userId', ${r.user_id}, 'sessionId', ${r.session_id}, 'rev', ${r.rev}, 'revokedAt', ${r.revoked_at}) order by id)
        from ${revocation} where id > ${after} or ${late}), '[]'::jsonb) as entries`.execute(store.db)
  const row = rows[0]!
  return { userTrigger: row.userTrigger, at: row.at, entries: row.entries.map((entry) => ({ ...entry, revokedAt: new Date(entry.revokedAt) })) }
}

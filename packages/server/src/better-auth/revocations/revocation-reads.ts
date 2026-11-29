import { sql } from 'kysely'
import type { StoreSql } from '../store/store-sql'
import { revocationRoutine, revocationTriggers } from './revocation-names'

/**
 * One token revocation: of one session, or with `sessionId` null of every token of the user issued before it commits.
 * Ids commit in order, as one writer at a time takes them (`store/steps/auth/007-token-revocations.ts`), so an id
 * tells an entry apart from the tokens issued while it had not committed.
 */
export type Revocation = { id: number; userId: string; sessionId: string | null; revokedAt: Date }

/**
 * What one read of the revocations gives: the entries after the id asked for, and whether the user table's trigger
 * stands, without which a role change or a ban writes no entry.
 */
export type RevocationsRead = { userTrigger: boolean; entries: Revocation[] }

/**
 * A token's `rev` claim: the user's latest committed revocation, or 0, read before the session and the user are. Every
 * entry up to it had committed, so what it changed was there to read; a later one may have committed after those
 * reads, which only the store can tell.
 */
export const revocationHorizon = async (store: StoreSql, userId: string) => {
  const revocation = store.table('token_revocation')
  const { rows } = await sql<{ rev: string }>`select coalesce(max(id), 0) as rev from ${revocation} where ${revocation.columns.user_id} = ${userId}`.execute(store.db)
  return Number(rows[0]!.rev)
}

/**
 * Reads the revocations after the id `after`, 0 for every one, in one round trip. As ids commit in order, an entry
 * past the latest a read saw is one that committed after it.
 */
export const readRevocations = async (store: StoreSql, after: number): Promise<RevocationsRead> => {
  const revocation = store.table('token_revocation')
  const r = revocation.columns
  const user = store.table('user')
  const trigger = revocationRoutine(revocation.name, revocationTriggers.user)
  const { rows } = await sql<{ userTrigger: boolean; entries: { id: number; userId: string; sessionId: string | null; revokedAt: string }[] }>`select
      exists (select from pg_catalog.pg_trigger where tgrelid = pg_catalog.to_regclass(${String(user)}) and tgname = ${trigger} and tgenabled in ('O', 'A')) as "userTrigger",
      coalesce((select jsonb_agg(jsonb_build_object('id', id, 'userId', ${r.user_id}, 'sessionId', ${r.session_id}, 'revokedAt', ${r.revoked_at}) order by id)
        from ${revocation} where id > ${after}), '[]'::jsonb) as entries`.execute(store.db)
  const row = rows[0]!
  return { userTrigger: row.userTrigger, entries: row.entries.map((entry) => ({ ...entry, revokedAt: new Date(entry.revokedAt) })) }
}

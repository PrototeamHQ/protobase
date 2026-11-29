import { sql } from 'kysely'
import type { StoreSql } from '../store/store-sql'
import { revocationRoutine, revocationTriggers } from './revocation-names'

/**
 * One token revocation: of one session, or with `sessionId` null of every token of the user issued before it. `txid`
 * is the transaction that wrote it, which tells it apart from the tokens issued while it had not committed.
 */
export type Revocation = { id: number; txid: number; userId: string; sessionId: string | null; revokedAt: Date }

/**
 * What one read of the revocations gives: the entries committed since the snapshot asked for, the snapshot of this
 * read for the next one, and whether the user table's trigger stands, without which a role change or a ban writes no
 * entry.
 */
export type RevocationsRead = { userTrigger: boolean; snapshot: string; entries: Revocation[] }

/**
 * A token's `rev` claim: the oldest transaction still open when it was issued, read before the session and the user
 * are. Every transaction below it had ended, so what it changed was there to read; an entry of a transaction at or
 * past it may have committed after those reads, which only the store can tell.
 */
export const revocationHorizon = async (store: StoreSql) => {
  const { rows } = await sql<{ rev: string }>`select pg_catalog.pg_snapshot_xmin(pg_catalog.pg_current_snapshot())::text as rev`.execute(store.db)
  return Number(rows[0]!.rev)
}

/**
 * Reads the revocations committed since the snapshot `since`, every one without it, in one round trip: by commit, not
 * by id or time, so an entry of a transaction that stays open is read once it commits, however late.
 */
export const readRevocations = async (store: StoreSql, since?: string): Promise<RevocationsRead> => {
  const revocation = store.table('token_revocation')
  const r = revocation.columns
  const user = store.table('user')
  const trigger = revocationRoutine(revocation.name, revocationTriggers.user)
  // Transactions below the snapshot's xmin had ended before it, so their entries were read then; the index finds the rest.
  const committed =
    since === undefined
      ? sql`true`
      : sql`${r.txid} >= pg_catalog.pg_snapshot_xmin(${since}::pg_catalog.pg_snapshot) and not pg_catalog.pg_visible_in_snapshot(${r.txid}, ${since}::pg_catalog.pg_snapshot)`
  const { rows } = await sql<{ userTrigger: boolean; snapshot: string; entries: { id: number; txid: string; userId: string; sessionId: string | null; revokedAt: string }[] }>`select
      exists (select from pg_catalog.pg_trigger where tgrelid = pg_catalog.to_regclass(${String(user)}) and tgname = ${trigger} and tgenabled in ('O', 'A')) as "userTrigger",
      pg_catalog.pg_current_snapshot()::text as snapshot,
      coalesce((select jsonb_agg(jsonb_build_object('id', id, 'txid', ${r.txid}::text, 'userId', ${r.user_id}, 'sessionId', ${r.session_id}, 'revokedAt', ${r.revoked_at}) order by id)
        from ${revocation} where ${committed}), '[]'::jsonb) as entries`.execute(store.db)
  const row = rows[0]!
  return { userTrigger: row.userTrigger, snapshot: row.snapshot, entries: row.entries.map((entry) => ({ ...entry, txid: Number(entry.txid), revokedAt: new Date(entry.revokedAt) })) }
}

import { liveTokenSeconds } from '../live/token/live-subject'

/**
 * Whether `changes.revocations`, which the changes service creates and reads, is there, read from the catalog alone, so
 * a role without a grant on it still finds it, and fails on the write instead of skipping it.
 */
export const revocationsTableExists = `exists (select from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'changes' and c.relname = 'revocations')`

/** The ended sessions a trigger revokes: `from`, rows `e` with the end column, and `sid`, each one's session id. */
export type EndedSessions = { sid: string; from: string }

/**
 * The PL/pgSQL of the session trigger that records each ended session of the transition table `ended` (or of `ended`'s
 * rows) in `changes.revocations` while that table exists, in the transaction that ends it, so the changes service stops
 * serving that session's live tokens. Its `exp` is the latest expiry a live token of the session can have:
 * `liveTokenSeconds` after this moment, at most the session's own end `expiresAt` (as SQL names the column; a null end
 * is none), both in whole seconds rounded up. A session past that has no token left and writes no row; the revocations
 * already past it are deleted. It reads the clock, not the transaction's start, so a token issued while the
 * transaction runs is still covered. A block of its own, its variable named through the block's label and the
 * session's columns through their table, so a session column may have any name.
 */
export const sessionRevocationsSql = (expiresAt: string, ended: EndedSessions = { sid: 'e.id::text', from: 'ended e' }) => `  if ${revocationsTableExists} then
    <<revocation>>
    declare
      ended_at numeric := extract(epoch from clock_timestamp());
    begin
      delete from changes.revocations r where r.exp <= revocation.ended_at;
      insert into changes.revocations (sid, exp)
      select revoked.sid, revoked.exp from (
        select ${ended.sid} as sid, least(ceil(revocation.ended_at)::bigint + ${liveTokenSeconds}, ceil(extract(epoch from e.${expiresAt}))::bigint) as exp from ${ended.from}
      ) revoked
      where revoked.exp > revocation.ended_at;
    end;
  end if;`

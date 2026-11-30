import { liveTokenSeconds } from '../live/token/live-subject'

/**
 * Whether `changes.revocations`, which the changes service creates and reads, is there, read from the catalog alone, so
 * a role without a grant on it still finds it, and fails on the write instead of skipping it.
 */
export const revocationsTableExists = `exists (select from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'changes' and c.relname = 'revocations')`

/**
 * The PL/pgSQL of the session trigger that records each ended session of the transition table `ended` in
 * `changes.revocations` while that table exists, in the transaction that ends it, so the changes service stops serving
 * that session's live tokens. Its `exp` is the latest expiry a live token of the session can have: `liveTokenSeconds`
 * after this moment, at most the session's own end `expiresAt` (as SQL names the column), both in whole seconds rounded
 * up. A session past that has no token left and writes no row; the revocations already past it are deleted. It reads
 * the clock, not the transaction's start, so a token issued while the transaction runs is still covered. Takes the
 * variable `ended_at numeric` from the function's declarations.
 */
export const sessionRevocationsSql = (expiresAt: string) => `  if ${revocationsTableExists} then
    ended_at := extract(epoch from clock_timestamp());
    delete from changes.revocations where exp <= ended_at;
    insert into changes.revocations (sid, exp)
    select sid, exp from (
      select id::text as sid, least(ceil(ended_at)::bigint + ${liveTokenSeconds}, ceil(extract(epoch from ${expiresAt}))::bigint) as exp from ended
    ) revoked
    where exp > ended_at;
  end if;`

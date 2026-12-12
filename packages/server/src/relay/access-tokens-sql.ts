import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { quoteIdent } from '../changes/capture-sql'
import { jobsSchema } from '../jobs/schema'
import { accessTokenSessionPrefix } from '../live/token/token-session'
import { sessionRevocationsSql } from './session-revocations-sql'
import { closeSessionsJob, relaySchema } from './sessions-sql'

/** Bumped whenever the objects below change, so the next migration writes them again. */
export const accessTokensVersion = 1

/**
 * The auth store's personal access token table and user table by the SQL names the triggers read: each table as SQL
 * names it, the token's user and expiry columns, and the user's ban column.
 */
export type AccessTokenTables = { tokens: string; user: string; expiresAt: string; users: string; banned: string }

/** The triggers: one on the token table for deleted tokens, one on the user table for bans. */
export const accessTokenTriggers = { ended: 'relay_access_token_ended', banned: 'relay_access_token_user_banned' } as const

const endedFunction = `${relaySchema}.access_token_ended()`
const bannedFunction = `${relaySchema}.access_token_user_banned()`

/**
 * The functions' comment: their version and the columns their bodies read, so functions written for other column names
 * read as ones to write again.
 */
export const accessTokenFunctionComment = ({ user, expiresAt, banned }: Pick<AccessTokenTables, 'user' | 'expiresAt' | 'banned'>) => `Protobase relay access tokens ${accessTokensVersion}: ${user}, ${expiresAt}, ${banned}`

const literal = (text: string) => `'${text.replaceAll("'", "''")}'`

// The body that ends the tokens `from` selects as `e`: their sockets closed by the relay's job, their live tokens revoked.
const endTokens = (expiresAt: string, from: string) => {
  const sid = `${literal(accessTokenSessionPrefix)} || e.id::text`
  return `declare
  ids jsonb;
begin
  select jsonb_agg(${sid}) into ids from ${from};
  if ids is null then
    return null;
  end if;
  perform ${jobsSchema}.enqueue('${closeSessionsJob}', jsonb_build_object('sessions', ids));
${sessionRevocationsSql(quoteIdent(expiresAt), { sid, from })}
  return null;
end`
}

/**
 * The functions and triggers that end a personal access token's relay sockets and live tokens, as the sessions trigger
 * ends a sign-in session's, in the transaction that ends it: a statement that deletes tokens (a revoke, the deletion of
 * their user or organization, or SQL), and one that bans users, which leaves their tokens in place but refuses them,
 * ends those of the users it bans. Their session ids are `accessTokenSession`'s.
 */
export const accessTokensSql = (tables: AccessTokenTables) => {
  const { tokens, user, expiresAt, users, banned } = tables
  const comment = literal(accessTokenFunctionComment(tables))
  const newlyBanned = `${tokens} e join added n on n.id = e.${quoteIdent(user)} join removed o on o.id = n.id where n.${quoteIdent(banned)} is true and o.${quoteIdent(banned)} is not true`
  return [
    `create schema if not exists ${relaySchema}`,
    `create or replace function ${endedFunction} returns trigger
language plpgsql as $$
${endTokens(expiresAt, 'ended e')}
$$`,
    `comment on function ${endedFunction} is ${comment}`,
    `create or replace function ${bannedFunction} returns trigger
language plpgsql as $$
${endTokens(expiresAt, newlyBanned)}
$$`,
    `comment on function ${bannedFunction} is ${comment}`,
    `drop trigger if exists ${accessTokenTriggers.ended} on ${tokens}`,
    `create trigger ${accessTokenTriggers.ended} after delete on ${tokens} referencing old table as ended for each statement execute function ${endedFunction}`,
    `drop trigger if exists ${accessTokenTriggers.banned} on ${users}`,
    // A trigger with transition tables takes no column list, so it compares the ban of every updated user.
    `create trigger ${accessTokenTriggers.banned} after update on ${users} referencing old table as removed new table as added for each statement execute function ${bannedFunction}`,
  ]
}

/** Drops both functions, and with them the triggers that call them, wherever they stand. */
export const dropAccessTokensSql = () => [`drop function if exists ${endedFunction} cascade`, `drop function if exists ${bannedFunction} cascade`]

/**
 * The token tables the ended trigger stands on, by schema and name, each with whether both triggers stand and fire
 * (`complete`) and the comment of the functions they call. Only reads the catalogue.
 */
export const accessTokenTriggersFound = async (db: Db) =>
  (
    await sql<{ schema: string; name: string; table: string; complete: boolean; comment: string | null }>`select n.nspname as schema, c.relname as name, c.oid::regclass::text as "table",
        t.tgenabled in ('O', 'A') and exists (
          select from pg_trigger b join pg_proc bp on bp.oid = b.tgfoid join pg_namespace bn on bn.oid = bp.pronamespace
          where bn.nspname = ${relaySchema} and bp.proname = 'access_token_user_banned' and b.tgname = ${accessTokenTriggers.banned} and b.tgenabled in ('O', 'A')
            and obj_description(bp.oid, 'pg_proc') = obj_description(p.oid, 'pg_proc')
        ) as complete,
        obj_description(p.oid, 'pg_proc') as comment
      from pg_trigger t join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace
      join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
      where pn.nspname = ${relaySchema} and p.proname = 'access_token_ended' and t.tgname = ${accessTokenTriggers.ended}`.execute(db)
  ).rows

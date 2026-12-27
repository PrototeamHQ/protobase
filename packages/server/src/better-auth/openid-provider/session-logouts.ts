import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { queueOptions } from '../../jobs/options'
import { jobsSchema } from '../../jobs/schema'
import { resourceEntry, statementsDigest } from '../../schema-modules/resource-difference'
import type { ModuleInput, ResourceEntry, ResourceReplaceable } from '../../schema-modules/schema-module'
import { generatedName } from '../names/identifier-length'
import { tableId } from '../names/identifiers'
import { ddl, ddlText } from '../store/ddl'
import type { StoreNames } from '../store/store-names'
import { logoutDeliveryQueue } from './logout-delivery'

// Row triggers of the same kind run in name order. Run after an actual deletion (a BEFORE trigger can
// cancel one), ahead of the RI_ConstraintTrigger that cascades it to the session's audiences.
const trigger = '00_protobase_session_logout'

/**
 * A deletion waits for a concurrent registration's key-share lock. The volatile trigger then reads the
 * committed origins with a fresh snapshot, before the cascade removes them. An expired session owes none.
 */
export const logoutJobsInput = (store: StoreNames | undefined): ModuleInput => {
  if (!store) throw new Error("The OpenID provider needs the app's auth store")
  const session = store.names.table('session')
  const audience = store.names.table('session_audience')
  const a = audience.columns
  const fn = tableId(audience.schema, generatedName(`${audience.name}_logout`))
  const job = sql.lit(logoutDeliveryQueue.name)
  const options = sql.lit(JSON.stringify(queueOptions(logoutDeliveryQueue)))
  const table = { ...(session.schema !== undefined && { schema: session.schema }), name: session.name }
  // A quoted table or column name can itself contain a dollar-quote delimiter.
  const body = ddlText(ddl`
declare
  destination record;
begin
  for destination in
    select a.${a.audience} as origin, a.${a.subject} as subject
    from ${audience} a where a.${a.session_id} = old.id
  loop
    -- A separate worker may not have started yet. Give the first job the delivery queue's retry policy too.
    if not exists (select from ${jobsSchema}.queue where name = ${job}) then
      perform ${jobsSchema}.create_queue(${job}, ${options});
    end if;
    -- The same per-origin sid as sessionSid, including for audiences recorded before this migration.
    if ${jobsSchema}.enqueue(${job}, jsonb_build_object(
      'audience', destination.origin, 'sub', destination.subject,
      'sid', translate(encode(sha256(convert_to('protobase-sid ' || destination.origin || ' ' || old.id::text, 'UTF8')), 'base64'), '+/=', '-_')
    )) is null then
      raise exception 'Could not queue back-channel logout';
    end if;
  end loop;
  return null;
end
`)
  const statements = ddlText(ddl`create or replace function ${fn}() returns trigger language plpgsql as ${sql.lit(body)};
drop trigger if exists ${trigger} on ${session};
create trigger ${trigger} after delete on ${session} for each row
when (old.${session.columns.expires_at} > pg_catalog.clock_timestamp()) execute function ${fn}();`)
  const input = { statements, session: String(session) }
  return { names: {}, resources: { session_logouts: { session: { table, input } } } }
}

type LogoutInput = { statements: string; session: string }

const marker = 'Protobase session logouts '
const comment = (input: LogoutInput) => marker + statementsDigest(input.statements)

/** Only the provider needs this trigger. MCP can keep all the same tables while the provider is off. */
export const sessionLogouts: ResourceReplaceable = {
  name: 'session_logouts',
  title: 'The trigger that queues back-channel logout on deletion',
  version: 1,
  compatibleFrom: 1,
  keptWhileOthers: false,
  sql: (_names, input) => {
    const logout = input as LogoutInput
    return `${logout.statements}\ncomment on trigger "${trigger}" on ${logout.session} is '${comment(logout)}';`
  },
  drop: (_names, table) => ddlText(ddl`drop trigger if exists ${trigger} on ${tableId(table.schema, table.name)};`),
}

/** The trigger a baseline or release finds, also when the provider is off and the next migration removes it. */
export const readSessionLogouts = async (db: Db, input: ModuleInput) => {
  const given = input.resources.session_logouts?.session
  const session = given && (given.input as LogoutInput).session
  const { rows } = await sql<{ schema: string; name: string; current_table: boolean; enabled: boolean; comment: string }>`
    select n.nspname as schema, c.relname as name, t.tgrelid = to_regclass(${session ?? null}) as current_table,
      t.tgenabled in ('O', 'A') as enabled, obj_description(t.oid, 'pg_trigger') as comment
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where t.tgname = ${trigger} and t.tgparentid = 0 and starts_with(obj_description(t.oid, 'pg_trigger'), ${marker})`.execute(db)
  const entries: Record<string, ResourceEntry> = {}
  for (const found of rows) {
    const table = { schema: found.schema, name: found.name }
    if (given && found.current_table) {
      const entry = resourceEntry(sessionLogouts, input.names, given)
      entries.session = found.enabled && found.comment === comment(given.input as LogoutInput) ? entry : { ...entry, digest: '' }
    } else {
      entries[`session on ${tableId(table.schema, table.name)}`] = { version: sessionLogouts.version, digest: '', table }
    }
  }
  return rows.length ? { session_logouts: entries } : undefined
}

import { sql } from 'kysely'
import { jobsSchema } from '../../../../jobs/schema'
import { generatedName } from '../../../names/identifier-length'
import { tableId } from '../../../names/identifiers'
import { ddl } from '../../ddl'
import type { Step } from '../step'

// Row triggers of the same kind run in name order. Run after an actual deletion (a BEFORE trigger can
// cancel one), ahead of the RI_ConstraintTrigger that cascades it to the session's audiences.
export const sessionLogoutTrigger = '00_protobase_session_logout'

/**
 * A deletion waits for a concurrent registration's key-share lock. The volatile trigger then reads the
 * committed origins with a fresh snapshot, before the cascade removes them. An expired session owes none.
 * Only a session with an audience needs jobs, so an MCP-only store works without the jobs schema.
 */
export const sessionLogouts: Step = {
  step: 3,
  version: 25,
  name: 'session_logouts',
  title: 'Back-channel logout jobs for each session deleted before expiry',
  tables: [],
  statements: ({ table }) => {
    const session = table('session')
    const audience = table('session_audience')
    const a = audience.columns
    const fn = tableId(audience.schema, generatedName(`${audience.name}_logout`))
    const job = sql.lit('protobase.backchannel-logout')
    return [
      // Recreated after an archive, when the function remains but the audience table is new.
      ddl`create or replace function ${fn}() returns trigger language plpgsql as $$
declare
  destination record;
begin
  for destination in
    select a.${a.audience} as origin, a.${a.subject} as subject
    from ${audience} a where a.${a.session_id} = old.id
  loop
    -- A separate worker may not have started yet. Give the first job the delivery queue's retry policy too.
    if not exists (select from ${jobsSchema}.queue where name = ${job}) then
      perform ${jobsSchema}.create_queue(${job}, '{"policy":"standard","retryLimit":174,"retryDelay":60,"retryBackoff":true,"retryDelayMax":3600}');
    end if;
    -- The same per-origin sid as sessionSid, including for audiences recorded before this step.
    if ${jobsSchema}.enqueue(${job}, jsonb_build_object(
      'audience', destination.origin, 'sub', destination.subject,
      'sid', translate(encode(sha256(convert_to('protobase-sid ' || destination.origin || ' ' || old.id::text, 'UTF8')), 'base64'), '+/=', '-_')
    )) is null then
      raise exception 'Could not queue back-channel logout';
    end if;
  end loop;
  return null;
end
$$`,
      ddl`create trigger ${sessionLogoutTrigger} after delete on ${session} for each row
when (old.${session.columns.expires_at} > pg_catalog.clock_timestamp()) execute function ${fn}()`,
    ]
  },
}

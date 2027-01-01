import type { ResourceModel } from '@protobase/schema'
import { quoteIdent, rowsDiffer, tableSql } from '../changes/capture-sql'
import { jobsSchema } from '../jobs/schema'
import { syncVia } from './sync-via'

/** The job that sends the waiting changes of a resource to its source. */
export const pushJobName = 'sync.push'

/** The version of the function `trackFunctionSql` writes, which its comment carries. */
export const trackVersion = 1

/**
 * `sync.track()`, the trigger that keeps a change made here for its source, in the transaction that makes it, and
 * queues the job that sends it. What the sync itself wrote, which the `via` of the actor tells, is skipped. A change
 * typed back before it left is none any more, and neither is one of a record deleted here. One the source refused is a
 * conflict once it changes here, if the source changed the field too. Its arguments: the resource,
 * the sync's `via`, the columns of the key and of the source's id, the fields and their columns, whether records made
 * here go to the source, and the setting that holds the actor.
 */
export const trackFunctionSql = `create or replace function "sync"."track"() returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp as $track$
declare
  actor jsonb := nullif(current_setting(TG_ARGV[7], true), '')::jsonb;
  old_row jsonb := case when TG_OP = 'INSERT' then '{}'::jsonb else to_jsonb(OLD) end;
  new_row jsonb := case when TG_OP = 'DELETE' then '{}'::jsonb else to_jsonb(NEW) end;
  record_key text := (case when TG_OP = 'DELETE' then old_row else new_row end) ->> TG_ARGV[2];
begin
  if TG_OP <> 'DELETE' then
    if actor ->> 'via' = TG_ARGV[1] then return null; end if;
    if new_row ->> TG_ARGV[3] is null and TG_ARGV[6] <> 'true' then return null; end if;
    if TG_OP = 'INSERT' and new_row ->> TG_ARGV[3] is not null then return null; end if;
    insert into "sync"."pending" as p ("resource", "key", "field", "old_value", "new_value", "actor")
      select TG_ARGV[0], record_key, f.name, coalesce(old_row -> f.col, 'null'), new_row -> f.col, actor ->> 'id'
      from unnest(TG_ARGV[4]::text[], TG_ARGV[5]::text[]) as f(name, col)
      where coalesce(old_row -> f.col, 'null') is distinct from new_row -> f.col
    on conflict ("resource", "key", "field") do update set
      "old_value" = case when p."state" = 'confirmed' then p."new_value" else p."old_value" end, "new_value" = excluded."new_value",
      "actor" = excluded."actor", "transaction" = excluded."transaction", "changed_at" = now(), "next_at" = now(), "attempts" = 0,
      "state" = case when p."state" in ('sending', 'conflict') then p."state" when p."source_value" is not null then 'conflict' else 'waiting' end, "error" = null, "refusal" = null, "ignored_at" = null,
      "opened_at" = case when p."source_value" is not null then p."opened_at" end;
    if not found then return null; end if;
  end if;
  with gone as (delete from "sync"."pending" where "resource" = TG_ARGV[0] and "key" = record_key
      and (TG_OP = 'DELETE' or ("state" <> 'sending' and "new_value" = coalesce("source_value", "old_value"))) returning *)
    insert into "sync"."log" ("source", "resource", "event", "record_key", "field", "change", "transaction", "attempt", "old_value", "new_value", "source_value", "actor", "reason")
      select substr(TG_ARGV[1], 6), g."resource", 'withdrawn', g."key", g."field", g."id", g."transaction", g."attempts", g."old_value", g."new_value", g."source_value", g."actor",
        case when TG_OP = 'DELETE' then 'The record was deleted here' end from gone g where g."state" <> 'confirmed';
  if TG_OP = 'DELETE' then
    delete from "sync"."creations" where "resource" = TG_ARGV[0] and "key" = record_key;
  else
    perform "${jobsSchema}".enqueue('${pushJobName}', jsonb_build_object('resource', TG_ARGV[0]), null, TG_ARGV[0]);
  end if;
  return null;
end
$track$;

comment on function "sync"."track"() is 'Protobase sync ${trackVersion}'`

const literal = (text: string) => `'${text.replaceAll("'", "''")}'`
const array = (items: readonly string[]) => `{${items.map((item) => `"${item.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`).join(',')}}`

const triggerNames = (table: { name: string }) => ({ update: `${table.name}_sync`, insert: `${table.name}_sync_insert`, delete: `${table.name}_sync_delete` })

/** What the triggers of one resource are made from. */
export const trackTriggers = (model: ResourceModel, changes: string) => {
  const { source, key, pushed, creates } = model.sync!
  const columnOf = (name: string) => model.fields[name]!.column
  const columns = pushed.map(columnOf)
  return { on: tableSql(model), names: triggerNames(model.table), columns, creates, args: [model.name, syncVia(source), columnOf(model.primaryKey[0]!), columnOf(key), array(pushed), array(columns), String(creates), `${changes}.actor`] }
}

export type TrackTriggers = ReturnType<typeof trackTriggers>

export const dropTrackTriggersSql = (on: string, table: { name: string }) =>
  Object.values(triggerNames(table)).map((name) => `drop trigger if exists ${quoteIdent(name)} on ${on};`).join('\n')

/** The triggers that keep the changes of one resource for its source, each dropped and made again. */
export const trackTriggersSql = ({ on, names, columns, creates, args }: TrackTriggers) => {
  const run = `execute function "sync"."track"(${args.map(literal).join(', ')});`
  return [
    ...Object.values(names).map((name) => `drop trigger if exists ${quoteIdent(name)} on ${on};`),
    `create trigger ${quoteIdent(names.update)} after update on ${on} for each row when (${rowsDiffer(columns)}) ${run}`,
    `create trigger ${quoteIdent(names.delete)} after delete on ${on} for each row ${run}`,
    ...(creates ? [`create trigger ${quoteIdent(names.insert)} after insert on ${on} for each row ${run}`] : []),
  ].join('\n')
}

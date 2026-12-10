import type { ResourceModel } from '@protobase/schema'
import { captureArgs, identifier, outboxInsert, quoteIdent, tableSql } from '../changes/capture-sql'
import { jobsSchema } from '../jobs/schema'

/** The job that runs an effect on its due changes, which a retried dead letter queues too. */
export const runJobName = 'effects.run'

/** The schema effects keep their pending changes and dead letters in. */
export const effectsSchema = 'effects'

/** The version of the functions and view `effectsFunctionsSql` writes, which their comments carry. */
export const effectsFunctionsVersion = 1

const functionsComment = `Protobase effects ${effectsFunctionsVersion}`

/**
 * Step 1, frozen once released. `pending`, a row per effect and record with a change the effect has not acted on yet:
 * `before` the record as it last acted on it and `after` the record now, by field name, `null` where the record owns no
 * outside object; `sequence` the change's place in commit order, so an older change delivered late is dropped;
 * `attempts`, `next_at` and `error` its retries; `claimed_until` the end of the run that holds it and `claim` that
 * run's own mark, so a run whose hold ended and was taken over writes nothing; `rerun` that a rerun came while a run
 * held it, so it runs again after. `dead`, a row per change that used up its attempts, as it was when it failed.
 */
export const effectsTablesSql = () => `create schema if not exists "${effectsSchema}";

create table if not exists "${effectsSchema}"."pending" (
  "effect" text not null,
  "key" text not null,
  "before" jsonb,
  "after" jsonb,
  "sequence" bigint not null,
  "attempts" integer not null default 0,
  "next_at" timestamptz not null default now(),
  "claimed_until" timestamptz,
  "claim" uuid,
  "rerun" boolean not null default false,
  "error" text,
  primary key ("effect", "key")
);

create index if not exists "pending_due" on "${effectsSchema}"."pending" ("effect", "next_at");

create table if not exists "${effectsSchema}"."dead" (
  "id" bigint generated always as identity primary key,
  "effect" text not null,
  "key" text not null,
  "before" jsonb,
  "after" jsonb,
  "sequence" bigint not null,
  "attempts" integer not null,
  "error" text,
  "failed_at" timestamptz not null default now(),
  unique ("effect", "key")
)`

/**
 * The body of `capture_deletes()`, whose arguments are `capture()`'s: the delete of a row a transaction made while it set
 * `<changes>.capture` to `off`, which `capture()` skips, into the outbox all the same, so its effects still remove what
 * the row owned. Any other delete is `capture()`'s.
 */
const captureDeletesBody = (changes: string) => `
declare
  kept text[] := TG_ARGV[1]::text[];
  old_row jsonb := to_jsonb(OLD);
  new_row jsonb;
  changed text[];
begin
  if current_setting('${changes}.capture', true) is distinct from 'off' then
    return null;
  end if;
${outboxInsert(changes)}  return null;
end
`

/**
 * `dead_letters`, the dead letters for the admin app's page: updating `retry` to true puts the change back among the
 * pending ones, under the pending change of the same record when there is one, which keeps its newer `after`, and
 * queues the effect's run; deleting a row deletes the dead letter. A later change of the record the effect brings in
 * step deletes its dead letter, so a retry never runs a change that was overtaken. `refuse_truncate()`, the trigger
 * that refuses to truncate a table with effects, which no row trigger sees. `capture_deletes()`, run as its owner like
 * `capture()`, in `changes`, the schema of the change capture.
 */
export const effectsFunctionsSql = (changes: string) => `create or replace view "${effectsSchema}"."dead_letters" as
select "id", "effect", "key", "before", "after", "attempts", "error", "failed_at", false as "retry" from "${effectsSchema}"."dead";
create or replace function "${effectsSchema}"."dead_letters_retry"() returns trigger
language plpgsql as $$
begin
  if new.retry then
    insert into "${effectsSchema}"."pending" ("effect", "key", "before", "after", "sequence")
    select "effect", "key", "before", "after", "sequence" from "${effectsSchema}"."dead" where "id" = old.id
    on conflict ("effect", "key") do update set "before" = excluded."before", "attempts" = 0, "next_at" = now(), "error" = null;
    delete from "${effectsSchema}"."dead" where "id" = old.id;
    perform ${jobsSchema}.enqueue('${runJobName}', jsonb_build_object('effect', old.effect), key => old.effect);
  end if;
  return new;
end
$$;
comment on function "${effectsSchema}"."dead_letters_retry"() is '${functionsComment}';
create or replace function "${effectsSchema}"."dead_letters_delete"() returns trigger
language plpgsql as $$
begin
  delete from "${effectsSchema}"."dead" where "id" = old.id;
  return old;
end
$$;
comment on function "${effectsSchema}"."dead_letters_delete"() is '${functionsComment}';
drop trigger if exists "dead_letters_retry" on "${effectsSchema}"."dead_letters";
create trigger "dead_letters_retry" instead of update on "${effectsSchema}"."dead_letters" for each row execute function "${effectsSchema}"."dead_letters_retry"();
drop trigger if exists "dead_letters_delete" on "${effectsSchema}"."dead_letters";
create trigger "dead_letters_delete" instead of delete on "${effectsSchema}"."dead_letters" for each row execute function "${effectsSchema}"."dead_letters_delete"();
create or replace function "${effectsSchema}"."refuse_truncate"() returns trigger
language plpgsql as $$
begin
  raise exception 'Cannot truncate %.%, which has effects: a truncate deletes no row their capture sees, so outside objects would be left behind. Delete its rows instead.', TG_TABLE_SCHEMA, TG_TABLE_NAME
    using errcode = 'feature_not_supported';
end
$$;
comment on function "${effectsSchema}"."refuse_truncate"() is '${functionsComment}';
create or replace function "${effectsSchema}"."capture_deletes"() returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp as $capture$${captureDeletesBody(changes)}$capture$;
comment on function "${effectsSchema}"."capture_deletes"() is '${functionsComment}'`

// A name ending in `suffix` within Postgres's 63 bytes: a long table name is cut, never the suffix.
const suffixed = (name: string, suffix: string) => `${identifier(name, 63 - suffix.length)}${suffix}`

/** The names of the triggers of the effects on `table`: the one that refuses a truncate, and the one that keeps deletes. */
export const effectTriggerNames = (table: { name: string }) => [suffixed(table.name, '_effects_truncate'), suffixed(table.name, '_effects_deletes')] as const

/** What the triggers of the effects on `model` are made from: its table as SQL, and `capture()`'s arguments for it. */
export const effectTriggers = (model: ResourceModel) => ({ table: tableSql(model), names: effectTriggerNames(model.table), args: captureArgs(model) })

export type EffectTriggers = ReturnType<typeof effectTriggers>

const quoteLiteral = (text: string) => `'${text.replaceAll("'", "''")}'`

/** The triggers of the effects on a table, each dropped and made again, so one of an earlier shape is replaced. */
export const effectTriggersSql = ({ table, names: [truncate, deletes], args }: EffectTriggers) =>
  [
    `drop trigger if exists ${quoteIdent(truncate)} on ${table};`,
    `create trigger ${quoteIdent(truncate)} before truncate on ${table} for each statement execute function "${effectsSchema}"."refuse_truncate"();`,
    `drop trigger if exists ${quoteIdent(deletes)} on ${table};`,
    `create trigger ${quoteIdent(deletes)} after delete on ${table} for each row execute function "${effectsSchema}"."capture_deletes"(${args.map(quoteLiteral).join(', ')});`,
  ].join('\n')

/**
 * `stopped_at`: since when a source does not work, once that is told. `cause`: why a read fails, for people. `log`: what
 * became of each change made here (`change`, its `sync.pending` id), that a source stopped and works again, and each row
 * that could not be taken. The indexes are a record's and a change's story in the log, and the issues view's: its rows in
 * its order, and one by its id.
 */
export const syncLogSql = `alter table "sync"."sources" add column "stopped_at" timestamptz;

alter table "sync"."reads" add column "cause" text;

create table "sync"."log" (
  "id" bigint generated always as identity primary key,
  "at" timestamptz not null default now(),
  "source" text not null,
  "resource" text,
  "event" text not null,
  "remote_key" text,
  "record_key" text,
  "field" text,
  "change" bigint,
  "transaction" bigint,
  "attempt" integer,
  "old_value" jsonb,
  "new_value" jsonb,
  "source_value" jsonb,
  "actor" text,
  "refusal" text,
  "reason" text
);

create index "log_record" on "sync"."log" ("resource", "record_key", "id");

create index "log_change" on "sync"."log" ("change", "event");

create index "problems_at" on "sync"."problems" ("at", ('row:' || "resource" || ':' || "remote_key"));

create index "problems_id" on "sync"."problems" (('row:' || "resource" || ':' || "remote_key"))`

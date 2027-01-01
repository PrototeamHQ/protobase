/**
 * `stopped_at`: since when a source does not work, once that is told. `cause`: why a read fails, for people. `log`:
 * that a source stopped and works again, and each row that could not be taken. The indexes are the issues view's: its
 * rows in its order, and one by its id.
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
  "reason" text
);

create index "log_at" on "sync"."log" ("at");

create index "problems_at" on "sync"."problems" ("at", ('row:' || "resource" || ':' || "remote_key"));

create index "problems_id" on "sync"."problems" (('row:' || "resource" || ':' || "remote_key"))`

/** The version of the view `syncIssuesSql` writes, which its comment carries. */
export const syncIssuesVersion = 1

/** What waits for a person: the resources whose reads fail, and the rows that could not be taken. */
export const syncIssuesSql = `create or replace view "sync"."issues" as
  select 'stopped:' || "resource" as "id", "resource", 'stopped' as "kind", null::text as "remote_key", string_agg(distinct "error", E'\\n') as "reason", min("failed_at") as "opened_at"
  from "sync"."reads" where "failed_at" is not null group by "resource"
  union all select 'row:' || "resource" || ':' || "remote_key", "resource", 'not_taken', "remote_key", "problem", "at" from "sync"."problems";

comment on view "sync"."issues" is 'Protobase sync ${syncIssuesVersion}'`

/**
 * `pending`: a row per field changed here that the source does not have yet: `old_value` what the source had,
 * `new_value` what it should get, `sent_value` what is on its way, and `source_value` what the source has instead when
 * both changed. `refusal` is why a `failed` one was not taken: the value is `invalid` there, its author is `forbidden`
 * to make it, the record is `gone`, or the source keeps `failing` on it. `ignored_at`: since when its author wants to see
 * no more of that. `held_at`: since when the changes of a resource wait until a poll works. `creations`: the id each
 * record made here is sent with, from its first try until the source has it, and the ids reads brought in meanwhile.
 * `people`: who the source's people are here, by address, and `people_at` when they were last read. The log gets what
 * became of each change made here (`change`, its `pending` id). The indexes are what to send next, the issues view's, a
 * user's person, and a record's and a change's story in the log.
 */
export const syncPendingSql = `alter table "sync"."resources" add column "held_at" timestamptz;

alter table "sync"."sources" add column "people_at" timestamptz;

create table "sync"."pending" (
  "id" bigint generated always as identity unique,
  "resource" text not null,
  "key" text not null,
  "field" text not null,
  "old_value" jsonb not null,
  "new_value" jsonb not null,
  "sent_value" jsonb,
  "source_value" jsonb,
  "source_by" text,
  "source_at" timestamptz,
  "state" text not null default 'waiting' check ("state" in ('waiting', 'sending', 'confirmed', 'conflict', 'failed')),
  "refusal" text check ("refusal" in ('invalid', 'forbidden', 'gone', 'failing')),
  "error" text,
  "actor" text,
  "transaction" bigint not null default pg_current_xact_id()::text::bigint,
  "changed_at" timestamptz not null default now(),
  "attempts" integer not null default 0,
  "next_at" timestamptz not null default now(),
  "claimed_at" timestamptz,
  "confirmed_at" timestamptz,
  "opened_at" timestamptz,
  "ignored_at" timestamptz,
  primary key ("resource", "key", "field")
);

create index "pending_due" on "sync"."pending" ("resource", "state", "next_at");

create index "pending_open_at" on "sync"."pending" ("opened_at", ('change:' || "id"::text)) where "state" in ('conflict', 'failed');

create index "pending_open_id" on "sync"."pending" (('change:' || "id"::text)) where "state" in ('conflict', 'failed');

create table "sync"."people" ("source" text not null, "id" text not null, "email" text, "name" text, "user_id" text, primary key ("source", "id"));

create index "people_user" on "sync"."people" ("source", "user_id");

create table "sync"."creations" ("resource" text not null, "key" text not null, "id" uuid not null default gen_random_uuid(), "brought" text[] not null default '{}', primary key ("resource", "key"));

alter table "sync"."log" add column "record_key" text, add column "field" text, add column "change" bigint, add column "transaction" bigint, add column "attempt" integer,
  add column "old_value" jsonb, add column "new_value" jsonb, add column "source_value" jsonb, add column "actor" text, add column "refusal" text;

create index "log_record" on "sync"."log" ("resource", "record_key", "id");

create index "log_change" on "sync"."log" ("change", "event")`

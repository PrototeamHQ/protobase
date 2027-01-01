/**
 * `sources`: until when a source takes no requests, and how often in a row it refused one. `resources`: what each
 * resource's map was when it was last read. `reads`: where each read of a resource is, saved with its page, and since
 * when and why it fails; `repeats` is how many pages in a row ended with the same row, and `rechecking` whether everything
 * is being read again, to find what is gone. `tombstones`: ids the source deleted. `seen`: ids that read listed so far.
 * `unmatched`: relations whose record is not here yet. `problems`: rows that could not be taken, and why.
 */
export const syncTablesSql = `create schema if not exists "sync";

create table "sync"."sources" ("name" text primary key, "blocked_until" timestamptz, "refusals" integer not null default 0);

create table "sync"."resources" ("resource" text primary key, "source" text not null, "shape" text);

create table "sync"."reads" (
  "resource" text not null,
  "read" text not null check ("read" in ('everything', 'changed', 'deleted')),
  "since" timestamptz,
  "cursor" text,
  "last" jsonb,
  "skip" integer not null default 0,
  "repeats" integer not null default 0,
  "rechecking" boolean not null default false,
  "started_at" timestamptz,
  "done_at" timestamptz,
  "error" text,
  "failed_at" timestamptz,
  primary key ("resource", "read")
);

create table "sync"."tombstones" ("resource" text not null, "remote_key" text not null, "deleted_at" timestamptz not null default now(), primary key ("resource", "remote_key"));

create table "sync"."seen" ("resource" text not null, "remote_key" text not null, primary key ("resource", "remote_key"));

create table "sync"."unmatched" ("resource" text not null, "remote_key" text not null, "field" text not null, "value" text not null, "several" boolean not null default false, primary key ("resource", "remote_key", "field"));

create table "sync"."problems" ("resource" text not null, "remote_key" text not null, "problem" text not null, "at" timestamptz not null default now(), primary key ("resource", "remote_key"))`

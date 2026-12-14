import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { quoteIdent } from '../changes/capture-sql'
import type { ModuleInput, ModuleModel, SchemaModule } from '../schema-modules/schema-module'

// The table as step 1 wrote it, frozen once released, as every step is.
const noticesTableSql = (schema: string) => {
  const table = `${quoteIdent(schema)}."notices"`
  return `create table if not exists ${table} (
  "id" bigint generated always as identity primary key,
  "resource" text not null,
  "record_key" text not null,
  "tenant_id" text,
  "operation" text not null check ("operation" in ('create', 'update', 'delete', 'undelete')),
  "at" timestamptz not null default now()
);
create index if not exists "notices_at" on ${table} ("at")`
}

/** The notices table as the database has it: step 1 once it is there. */
const readNotices = async (db: Db, { names }: ModuleInput): Promise<ModuleModel | undefined> => {
  const { rows } = await sql<{ found: boolean }>`select to_regclass(${`${quoteIdent(names.schema!)}."notices"`}) is not null as found`.execute(db)
  return rows[0]!.found ? { lastStep: 1, replaceables: {}, names } : undefined
}

/**
 * The notices table in the schema `events` names (`names.schema`), which the open pages of an earlier version's live
 * resources refreshed from. No app needs it any more, as pages hear of changes over the relay: it stays registered so a
 * snapshot or record that has it is still read, and its table stays until a migration of the project's own drops it.
 */
export const noticesModule: SchemaModule = {
  label: 'the notices table',
  title: 'The notices table of the resources with live updates',
  steps: [{ step: 1, name: 'notices', title: 'The notices table', additive: true, sql: (names) => `create schema if not exists ${quoteIdent(names.schema!)};\n${noticesTableSql(names.schema!)};` }],
  replaceables: [],
  resourceReplaceables: [],
  read: readNotices,
}

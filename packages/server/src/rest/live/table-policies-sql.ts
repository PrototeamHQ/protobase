import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ColumnType } from './column-constant'

/** A read policy of the table that applies to the role, with its `USING` as `pg_get_expr` writes it, names schema-qualified. */
export type TablePolicy = { name: string; permissive: boolean; using: string | null }

/** What a live token of a role's read needs of the table: whether row security is on, its read policies and its columns. */
export type TableSecurity = { rowSecurity: boolean; policies: TablePolicy[]; columns: Map<string, ColumnType & { selectable: boolean }> }

/**
 * The table's row security, the `SELECT` and `ALL` policies of `role` and the roles whose privileges it inherits, as row
 * security applies them, and its columns
 * with their types, whether their collation is nondeterministic, and whether `role` may select them, read as the app in the transaction's snapshot. The policies are
 * written with an empty search path, so every function and table they name is schema-qualified, and the search path
 * is put back after. `table` is its name as `regclass` reads it, quoted and schema-qualified.
 */
export const tableSecurity = async (trx: Db, table: string, role: string): Promise<TableSecurity> => {
  const { rows: [path] } = await sql<{ path: string }>`select current_setting('search_path') as path`.execute(trx)
  await sql`select set_config('search_path', '', true)`.execute(trx)
  const { rows: policies } = await sql<TablePolicy>`
    select p.polname as name, p.polpermissive as permissive, pg_get_expr(p.polqual, p.polrelid) as using
    from pg_policy p
    where p.polrelid = ${table}::regclass and p.polcmd in ('r', '*')
      and exists (select 1 from unnest(p.polroles) r where r = 0 or pg_has_role(${role}, r, 'USAGE'))
    order by p.polname`.execute(trx)
  await sql`select set_config('search_path', ${path!.path}, true)`.execute(trx)
  const { rows: [relation] } = await sql<{ row_security: boolean }>`select relrowsecurity as row_security from pg_class where oid = ${table}::regclass`.execute(trx)
  const { rows: columns } = await sql<{ name: string; type: string; enum: boolean; nondeterministic: boolean; selectable: boolean }>`
    select a.attname as name, t.typname as type, t.typtype = 'e' as enum, coalesce(not c.collisdeterministic, false) as nondeterministic,
      has_column_privilege(${role}, a.attrelid, a.attnum, 'SELECT') as selectable
    from pg_attribute a join pg_type t on t.oid = a.atttypid left join pg_collation c on c.oid = a.attcollation
    where a.attrelid = ${table}::regclass and a.attnum > 0 and not a.attisdropped
    order by a.attnum`.execute(trx)
  return {
    rowSecurity: relation!.row_security,
    policies,
    columns: new Map(columns.map(({ name, type, enum: isEnum, nondeterministic, selectable }) => [name, { type, enum: isEnum, ...(nondeterministic && { nondeterministic: true as const }), selectable }])),
  }
}

/** The caller constants' values as Postgres prints them, evaluated together as the caller; null for SQL's null. */
export const callerValues = async (trx: Db, constants: readonly string[]): Promise<Map<string, string | null>> => {
  const distinct = [...new Set(constants)]
  if (distinct.length === 0) return new Map()
  const select = distinct.map((constant, index) => `(${constant})::text as "${index}"`).join(', ')
  const { rows: [row] } = await sql<Record<string, string | null>>`select ${sql.raw(select)}`.execute(trx)
  return new Map(distinct.map((constant, index) => [constant, row![String(index)] ?? null]))
}

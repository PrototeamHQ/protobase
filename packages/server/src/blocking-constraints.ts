import { sql } from 'kysely'
import type { Db } from '@protobase/query'

/**
 * A foreign key from `schema.table`'s `columns` to `referenced.schema.table`'s `referenced.columns`, in the same order,
 * that refuses a delete of a referenced row while rows point at it. `visible` says whether the table's bare name finds
 * it on the search path, as a model without a schema reads it.
 */
export type ForeignKey = { name: string; schema: string; table: string; visible: boolean; columns: string[]; referenced: { schema: string; table: string; visible: boolean; columns: string[] } }

type Row = { name: string; schema: string; table: string; visible: boolean; columns: string[]; referenced_schema: string; referenced_table: string; referenced_visible: boolean; referenced_columns: string[] }

/**
 * Every foreign key of the database that refuses a delete while rows point at the row: those with `on delete` `no
 * action` or `restrict`, not those that cascade or set null, in one catalog query. The partitions' copies of a
 * partitioned table's key are left out, as the key itself covers their rows.
 */
export const blockingForeignKeys = async (db: Db): Promise<ForeignKey[]> => {
  const { rows } = await sql<Row>`
    select c.conname as name, n.nspname as schema, r.relname as table, pg_table_is_visible(r.oid) as visible,
      (select array_agg(a.attname order by k.i) from unnest(c.conkey) with ordinality as k(num, i)
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.num)::text[] as columns,
      fn.nspname as referenced_schema, f.relname as referenced_table, pg_table_is_visible(f.oid) as referenced_visible,
      (select array_agg(a.attname order by k.i) from unnest(c.confkey) with ordinality as k(num, i)
        join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.num)::text[] as referenced_columns
    from pg_constraint c
    join pg_class r on r.oid = c.conrelid
    join pg_namespace n on n.oid = r.relnamespace
    join pg_class f on f.oid = c.confrelid
    join pg_namespace fn on fn.oid = f.relnamespace
    where c.contype = 'f' and c.conparentid = 0 and c.confdeltype in ('a', 'r')
      and n.nspname not in ('pg_catalog', 'information_schema')
    order by fn.nspname, f.relname, n.nspname, r.relname, c.conname`.execute(db)
  return rows.map((row) => ({
    name: row.name,
    schema: row.schema,
    table: row.table,
    visible: row.visible,
    columns: row.columns,
    referenced: { schema: row.referenced_schema, table: row.referenced_table, visible: row.referenced_visible, columns: row.referenced_columns },
  }))
}

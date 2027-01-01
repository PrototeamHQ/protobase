import postgres from 'postgres'
import type { AppliedStep, LiveStore, StoreNames } from '@protobase/server/internal'

/**
 * The auth store at `url` as its schema has it, read once in a read-only transaction: every relation of the store's
 * schema with its kind and columns, and the parts of steps it recorded in `auth_steps`. Refuses a store without it.
 */
export const readLiveStore = async (url: string, names: StoreNames): Promise<LiveStore> => {
  const sql = postgres(url, { max: 1, onnotice: () => {} })
  const steps = names.names.table('auth_steps')
  try {
    return await sql.begin('read only', async (tx) => {
      const rows = await tx<{ name: string; kind: string; columns: string[] }[]>`
        select c.relname as name, c.relkind as kind,
          array(select a.attname::text from pg_catalog.pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped order by a.attnum) as columns
        from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = coalesce(${names.schema ?? null}::text, current_schema()) and c.relkind in ('r', 'p', 'v', 'm', 'f')`
      const relations = Object.fromEntries(rows.map(({ name, kind, columns }) => [name, { kind, columns }]))
      if (relations[steps.name]) {
        const { module, step, target } = steps.columns
        const applied = await tx.unsafe<AppliedStep[]>(`select ${String(module)} as module, ${String(step)} as step, ${String(target)} as target from ${String(steps)}`)
        return { applied: applied.map((part) => ({ ...part, step: Number(part.step) })), relations }
      }
      throw new Error(`The auth store has no ${steps.name} table; apply the auth store migrations first`)
    })
  } finally {
    await sql.end()
  }
}

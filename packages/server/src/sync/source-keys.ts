import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { Synced } from './synced'
import { writeEach } from './write-rows'

/**
 * The source's ids as the column that keeps them writes them, so `01` and `1` of a number are one record wherever ids
 * are kept or compared. `problems` are those the column cannot hold.
 */
export const sourceKeys = async (trx: Db, { table, remote }: Synced, given: readonly string[]) => {
  const keys = new Map<string, string>()
  const problems = await writeEach(trx, [...new Set(given)].map((key) => ({ key })), async (some) => {
    const { rows } = await sql<{ given: string; key: string }>`select g."given", v.${sql.id(remote)}::text as key from unnest(${some.map((one) => one.key)}::text[]) as g("given")
      cross join lateral jsonb_populate_record(null::${table}, jsonb_build_object(${remote}::text, g."given")) as v`.execute(trx)
    for (const one of rows) keys.set(one.given, one.key)
  })
  return { keys, problems }
}

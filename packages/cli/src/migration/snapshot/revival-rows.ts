import postgres from 'postgres'
import { keptTables, type StoreNames } from '@protobase/server/internal/migrations'
import type { KeptModule } from './snapshot-file'

/** A module turned on again whose kept tables hold rows: each such table with its count, as `name count`, joined. */
export type RevivedRows = { module: KeptModule['module']; found: string }

type KeptTable = ReturnType<typeof keptTables>[number]

/** The kept rows that need confirmation, grouped by module under the app's table names. */
export const countRevivedRows = async (names: StoreNames, revived: readonly KeptModule[], count: (table: KeptTable) => Promise<number>) => {
  const found: RevivedRows[] = []
  for (const { module, step } of revived) {
    const counts: string[] = []
    for (const table of keptTables(names, module, step)) {
      const rows = await count(table)
      if (rows > 0) counts.push(`${table.name} ${rows}`)
    }
    if (counts.length > 0) found.push({ module, found: counts.sort().join(', ') })
  }
  return found
}

/** Count the rows that would come back into use in a read-only transaction. */
export const revivedRows = async (url: string, names: StoreNames, revived: readonly KeptModule[]): Promise<RevivedRows[]> => {
  const sql = postgres(url, { max: 1, onnotice: () => {} })
  try {
    return await sql.begin('read only', (tx) => countRevivedRows(names, revived, async (table) => {
      const [row] = await tx.unsafe<{ rows: number }[]>(`select count(*)::int as rows from ${String(table)}`)
      return row!.rows
    }))
  } finally {
    await sql.end()
  }
}

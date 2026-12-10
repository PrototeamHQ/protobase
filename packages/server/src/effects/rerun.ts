import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { KeyValue, ResourceModel } from '@protobase/schema'
import { encodeKey } from '@protobase/schema/internal'
import { tableSql } from '../changes/capture-sql'
import { parseColumns } from '../changes/outbox'
import { recordOf } from '../changes/resource-change'
import { jobsSchema } from '../jobs/schema'
import { runJobName } from './effects-sql'
import { ownership, type PendingChange } from './pending-changes'
import { takeRerun } from './pending-store'

/** Records a rerun reads at a time. */
const page = 500

/**
 * The sequence of a rerun's changes: below any captured change's, so a change of a record that lands meanwhile keeps
 * its newer `after`.
 */
const rerunSequence = '0'

/**
 * Queues every record of the resource with the effect `name` that owns its outside objects as an update, from the
 * record as it is to the same record, so the effect's run brings each in step again, as it does after config the
 * records do not hold changed, or an outside object was changed by hand. Reads the records a page at a time by their
 * key past the page before, each page locked until it is queued, so a change of one of its records is captured after
 * and wins over it, and queues the effect's run. Returns how many it queued.
 */
export const rerunEffect = async (db: Db, models: readonly ResourceModel[], name: string) => {
  const model = models.find((candidate) => (candidate.effects ?? []).some((effect) => effect.name === name))
  if (!model) throw new Error(`The project has no effect "${name}"${models.some((one) => one.effects?.length) ? `: it has ${models.flatMap((one) => (one.effects ?? []).map((effect) => effect.name)).join(', ')}` : ''}`)
  const owns = ownership(model, model.effects!.find((effect) => effect.name === name)!)
  const columns = model.primaryKey.map((field) => model.fields[field]!.column)
  const key = sql.join(columns.map((column) => sql`t.${sql.id(column)}`))
  let queued = 0
  let last: KeyValue[] | undefined
  for (;;) {
    const past = last ? sql`where (${key}) > (${sql.join(last.map((value) => sql`${value}`))})` : sql``
    const rows = await db.transaction().execute(async (trx) => {
      const read = await sql<{ row: string } & Record<string, KeyValue>>`select to_jsonb(t)::text as row, ${key} from ${sql.raw(tableSql(model))} as t ${past} order by ${key} limit ${page} for share of t`.execute(trx)
      const records = read.rows.map((row) => recordOf(model, parseColumns(row.row, model)!)).filter(owns)
      const changes: PendingChange[] = records.map((record) => ({ effect: name, key: encodeKey(model.primaryKey.map((field) => record[field] as KeyValue)), before: record, after: record, sequence: rerunSequence }))
      await takeRerun(trx, changes)
      queued += changes.length
      return read.rows
    })
    if (rows.length < page) break
    last = columns.map((column) => rows.at(-1)![column]!)
  }
  await sql`select ${sql.raw(jobsSchema)}.enqueue(${runJobName}, ${JSON.stringify({ effect: name })}::jsonb, key => ${name})`.execute(db)
  return queued
}

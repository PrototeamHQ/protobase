import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { isDatabaseError } from '../../error-handler'
import { ConversationMoved, type ConversationRecord, type ConversationStore } from '../conversation-store'
import { recordsTable } from './conversations-sql'

const table = sql.raw(recordsTable)

/**
 * Conversations in the `assistant` schema's records table, which every process serving the app shares: an append is
 * one insert, so of two processes appending at one position only one gets it, and the other gets `ConversationMoved`.
 */
export const databaseConversationStore = (db: Db): ConversationStore => ({
  load: async (owner, id) => {
    const { rows } = await sql<{ record: ConversationRecord }>`select "record" from ${table} where "owner" = ${owner} and "conversation" = ${id} order by "position"`.execute(db)
    return rows.map((row) => row.record)
  },
  append: async (owner, id, position, records) => {
    if (records.length === 0) return
    const values = records.map((record, index) => sql`(${owner}, ${id}, ${position + index}, ${JSON.stringify(record)}::json)`)
    try {
      await sql`insert into ${table} ("owner", "conversation", "position", "record") values ${sql.join(values)}`.execute(db)
    } catch (error) {
      if (isDatabaseError(error) && error.code === '23505') throw new ConversationMoved()
      throw error
    }
  },
  size: async (owner, id) => {
    const { rows } = await sql<{ size: number }>`select count(*)::int as "size" from ${table} where "owner" = ${owner} and "conversation" = ${id}`.execute(db)
    return rows[0]!.size
  },
  list: async (owner) => {
    const { rows } = await sql<{ id: string; updated_at: Date }>`select "conversation" as "id", max("created_at") as "updated_at" from ${table} where "owner" = ${owner} group by "conversation" order by "updated_at" desc`.execute(db)
    return rows.map((row) => ({ id: row.id, updatedAt: row.updated_at }))
  },
})

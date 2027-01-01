import { sql, type Kysely } from 'kysely'
import { expect, vi } from 'vitest'

/**
 * Waits until the changes service streams from `slot`, which it makes as it starts. Making the slot waits for every
 * transaction open on the server, other tests' too. A slot with a confirmed position is not enough: the service drops
 * one whose snapshot it cannot read and makes another, and what is written in between reaches no live query.
 */
export const changesStream = async (db: Kysely<any>, slot: string) => {
  const state = async () => (await sql<{ state: string }>`select r.state from pg_replication_slots s join pg_stat_replication r on r.pid = s.active_pid where s.slot_name = ${slot}`.execute(db)).rows[0]?.state
  await vi.waitFor(async () => expect(await state()).toBe('streaming'), { timeout: 90_000, interval: 200 })
}

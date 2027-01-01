import { randomBytes } from 'node:crypto'
import { sql, type Kysely } from 'kysely'

// The WAL read back with pg_walinspect, which needs no logical replication: the test server runs at the default
// wal_level. Other databases on the server write WAL too, so a test follows the records of one transaction (`xid`).

export type WalRecord = { xid: string; resource_manager: string; record_type: string; description: string }
export type WalMessage = { xid: string; prefix: string; content: unknown }

/** The logical message a record holds; undefined for one that holds none. Its description is `transactional, prefix "<prefix>"; payload (<n> bytes): 7B 22 ...`. */
export const messageOf = (record: WalRecord): WalMessage | undefined => {
  const found = /^transactional, prefix "([^"]+)"; payload \(\d+ bytes\): ([0-9A-F ]+)$/.exec(record.description)
  if (!found) return
  const bytes = Uint8Array.from(found[2]!.trim().split(' '), (pair) => parseInt(pair, 16))
  return { xid: record.xid, prefix: found[1]!, content: JSON.parse(new TextDecoder().decode(bytes)) }
}

/**
 * The WAL written while `act` runs, in a database with the extension pg_walinspect. A replication slot holds it from
 * the start: a checkpoint removes the WAL nothing holds, and each database another test creates or drops makes one.
 * The slot is temporary, so a failure needs no cleanup that could hide it: Postgres drops the slot on an error of its
 * connection, or when that closes. The connection stays in use while `act` runs, so a `db` that `act` uses too needs a
 * pool of more than one.
 */
export const walDuring = (db: Kysely<any>, act: () => Promise<unknown>) =>
  db.connection().execute(async (held) => {
    const slot = `test_wal_${randomBytes(4).toString('hex')}`
    await sql`select pg_create_physical_replication_slot(${slot}, immediately_reserve => true, temporary => true)`.execute(held)
    const start = (await sql<{ lsn: string }>`select pg_current_wal_insert_lsn()::text as lsn`.execute(held)).rows[0]!.lsn
    await act()
    // Only what is flushed can be read, and with synchronous_commit off, as in CI, a commit returns before its records
    // are: a message flushed after them (the flush argument) flushes them first.
    await sql`select pg_logical_emit_message(false, 'test_flush', '', true)`.execute(held)
    const { rows } = await sql<WalRecord>`select xid::text as xid, resource_manager, record_type, description from pg_get_wal_records_info(${start}::pg_lsn, 'FFFFFFFF/FFFFFFFF'::pg_lsn) order by start_lsn`.execute(held)
    await sql`select pg_drop_replication_slot(${slot})`.execute(held)
    return rows
  })

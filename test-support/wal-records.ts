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

/** Where the WAL is now. */
export const walPosition = async (db: Kysely<any>) => (await sql<{ lsn: string }>`select pg_current_wal_insert_lsn()::text as lsn`.execute(db)).rows[0]!.lsn

/**
 * The records from there on, in a database with the extension pg_walinspect. It reads only what is flushed, and with
 * synchronous_commit off, as in CI, a commit returns before its records are: a message flushed after them (the flush
 * argument) flushes them first.
 */
export const walSince = async (db: Kysely<any>, start: string) => {
  await sql`select pg_logical_emit_message(false, 'test_flush', '', true)`.execute(db)
  return (await sql<WalRecord>`select xid::text as xid, resource_manager, record_type, description from pg_get_wal_records_info(${start}::pg_lsn, 'FFFFFFFF/FFFFFFFF'::pg_lsn) order by start_lsn`.execute(db)).rows
}

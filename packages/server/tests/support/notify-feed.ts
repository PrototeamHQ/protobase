import type { Entry } from '../../src/registry'
import { entriesByTable, pulledNotices, type PulledChange } from '../../src/realtime/changes-feed'
import type { Notice, NoticeFeed } from '../../src/realtime/notice-feed'
import type { PostgresDatabase } from '../../../../test-support/postgres-database'

const channel = 'test_changes'

/**
 * A trigger on `table` that sends each changed row's key, as protobase-changes pulls it from the WAL, over NOTIFY:
 * `key` names the key columns. Postgres delivers it once the transaction commits, in commit order.
 */
export const notifyTriggerSql = (table: string, key: readonly string[]) => `
create or replace function public.test_notify_change() returns trigger language plpgsql as $f$
declare
  row jsonb := to_jsonb(case when TG_OP = 'DELETE' then old else new end);
begin
  perform pg_notify('${channel}', jsonb_build_object(
    'resource', case when TG_TABLE_SCHEMA = 'public' then TG_TABLE_NAME else TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME end,
    'operation', lower(TG_OP),
    'key', (select jsonb_object_agg(e.key, e.value) from jsonb_each_text(row) e where e.key = any(TG_ARGV)),
    'at', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text);
  return null;
end $f$;
create trigger test_notify_change after insert or update or delete on ${table} for each row execute function public.test_notify_change(${key.map((column) => `'${column}'`).join(', ')});`

/**
 * The changes of the tables of `entries`, for a test on a database without logical replication, where no
 * protobase-changes runs: the rows `notifyTriggerSql`'s triggers send, mapped as the changes feed maps a pull's. Its
 * `close` goes before the database's.
 */
export const notifyFeed = async (pg: PostgresDatabase, entries: readonly Entry[]): Promise<NoticeFeed & { close: () => Promise<void> }> => {
  const byTable = entriesByTable(entries)
  const listeners = new Set<(notices: Notice[]) => void>()
  const client = await pg.pool({ max: 1 }).connect()
  client.on('notification', ({ payload }) => {
    const { at, ...change } = JSON.parse(payload!) as PulledChange & { at: string }
    const notices = pulledNotices([{ type: 'protobase.changes.transaction', time: at, cursor: '', data: { changes: [change] } }], byTable)
    for (const listener of listeners) listener(notices)
  })
  await client.query(`listen ${channel}`)
  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return { stop: () => void listeners.delete(listener) }
    },
    /** Stops listening and gives the connection back, before the database closes. */
    close: async () => {
      await client.query(`unlisten ${channel}`)
      client.release()
    },
  }
}

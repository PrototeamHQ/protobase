import { emitMessageSql } from '../changes/logical-message'

/**
 * The prefix of the message `realtime.send()` emits for each broadcast: `{ topic, event, payload, private }` as JSON,
 * `topic` as the caller wrote it, without realtime-js's `realtime:`. The changes service publishes each one, once its
 * transaction commits and in its order, to the topic's relay channel, `sb:<topic>` or, private, `sb-private:<topic>`.
 */
export const broadcastPrefix = 'protobase_broadcast'

/** The `realtime` schema the functions live in, as Supabase names it; an imported project has it already. */
export const broadcastsSchemaSql = 'create schema if not exists realtime;'

// The message of one broadcast: a payload without an `id` gets one, as on Supabase, so its receivers can tell repeats apart.
const message = `jsonb_build_object('topic', topic, 'event', event, 'payload', case when payload ? 'id' then payload else payload || jsonb_build_object('id', gen_random_uuid()) end, 'private', coalesce(private, true))::text`

/**
 * Supabase's `realtime.send()`, which broadcasts as a transactional logical message instead of a row of
 * `realtime.messages`, so a transaction rolled back sends nothing and nothing is stored. Whatever role runs it sends,
 * as no row is inserted for the policies on `realtime.messages` to check: those decide who receives, when a channel
 * joins. The API serves no function of the `realtime` schema, so a caller reaches it only through SQL of the app's,
 * such as a trigger. As Supabase's, it raises a warning rather than an error when it cannot send.
 */
export const sendFunctionSql = `create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language plpgsql set search_path = '' as $$
begin
  begin
    perform ${emitMessageSql(broadcastPrefix, message)};
  exception
    when others then
      raise warning 'WarnSendingBroadcastMessage: %', sqlerrm;
  end;
end;
$$;`

/** Supabase's `realtime.broadcast_changes()`, a row trigger's change sent with `realtime.send()`, as Supabase writes it. */
export const broadcastChangesFunctionSql = `create or replace function realtime.broadcast_changes(topic_name text, event_name text, operation text, table_name text, table_schema text, new record, old record, level text default 'ROW') returns void language plpgsql set search_path = '' as $$
declare
  row_data jsonb := '{}'::jsonb;
begin
  if level = 'STATEMENT' then
    raise exception 'function can only be triggered for each row, not for each statement';
  end if;
  if operation = 'INSERT' or operation = 'UPDATE' or operation = 'DELETE' then
    row_data := jsonb_build_object('old_record', old, 'record', new, 'operation', operation, 'table', table_name, 'schema', table_schema);
    perform realtime.send(row_data, event_name, topic_name);
  else
    raise exception 'Unexpected operation type: %', operation;
  end if;
exception
  when others then
    raise exception 'Failed to process the row: %', sqlerrm;
end;
$$;`

-- protobase:id app-module:%40protobase%2Fmodules%2Forders/003_copy_chosen_lines.sql
-- protobase:version 0.14.2
-- protobase:steps
-- protobase:model 44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a
-- protobase:additive
-- protobase:module {"module":"@protobase/modules/orders","version":"0.14.2","step":"003_copy_chosen_lines.sql","hash":"9b922204e84426cf305bbe141a2c39df1763c5f6d919a0a7d330c7e76b07f3e4"}
-- protobase:additive
-- Copies the lines named by `line_ids` to another record: every column both kinds of lines have, so the product of a
-- line and a column an app added to both come along.
create function sales.copy_lines(source regclass, line_ids bigint[], target regclass, target_key text, target_id bigint) returns void language plpgsql as $$
declare
  shared text;
begin
  select string_agg(quote_ident(s.attname), ', ' order by s.attnum) into shared
  from pg_attribute s
  join pg_attribute t on t.attrelid = target and t.attname = s.attname and t.attnum > 0 and not t.attisdropped
  where s.attrelid = source and s.attnum > 0 and not s.attisdropped
    and t.attidentity = '' and t.attgenerated = '' and s.attname not in ('created_at', 'updated_at');
  execute format('insert into %s (%I, %s) select $1, %s from %s where id = any ($2)', target, target_key, shared, shared, source)
    using target_id, line_ids;
end $$;

-- All lines of one record, such as an order's to its invoice.
create or replace function sales.copy_lines(source regclass, source_key text, source_id bigint, target regclass, target_key text, target_id bigint) returns void language plpgsql as $$
declare
  line_ids bigint[];
begin
  execute format('select array_agg(id) from %s where %I = $1', source, source_key) into line_ids using source_id;
  perform sales.copy_lines(source, line_ids, target, target_key, target_id);
end $$;

-- protobase:record app-module:%40protobase%2Fmodules%2Forders/003_copy_chosen_lines.sql
-- The row that records this migration as applied, which the server reads at startup.
create schema if not exists migrations;
create table if not exists migrations.history (
  id text primary key,
  number integer,
  name text not null,
  protobase_version text not null,
  model jsonb not null,
  model_hash text not null,
  physical jsonb not null,
  additive boolean,
  sql_hash text,
  applied_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz
);
create index if not exists history_applied_at on migrations.history (applied_at);
alter table migrations.history add column if not exists decisions jsonb, add column if not exists after_sql text;
insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql) select 'app-module:%40protobase%2Fmodules%2Forders/003_copy_chosen_lines.sql', 26, '026_orders_003_copy_chosen_lines', '0.14.2', coalesce((select model from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select model_hash from migrations.history order by applied_at desc limit 1), '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'), coalesce((select physical from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select decisions from migrations.history order by applied_at desc limit 1), null), true, 'd8d2f5813e719ae6066b8e3f5e2518a8ae7e87ef2631a3df34d391b2e4bd1a31', clock_timestamp(), null;

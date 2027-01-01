-- protobase:id 318a4058-6522-4f7c-8290-2fce5ec6caa4
-- protobase:version 0.14.2
-- protobase:steps
-- protobase:model 44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a
-- protobase:custom
-- protobase:breaks-older-code
-- What the ERP keeps of an order beside the orders module (config/orders/sales.ts).
alter table sales.orders
  add column owner_id integer references core.users (id),
  add column discount_percent numeric(5, 2) not null default 0,
  add column paid boolean not null default false;

create index orders_owner_idx on sales.orders (owner_id);
create index orders_paid_idx on sales.orders (organization_id, paid);

-- protobase:record 318a4058-6522-4f7c-8290-2fce5ec6caa4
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
insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql) select '318a4058-6522-4f7c-8290-2fce5ec6caa4', 15, '015_order_sales', '0.14.2', coalesce((select model from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select model_hash from migrations.history order by applied_at desc limit 1), '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'), coalesce((select physical from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select decisions from migrations.history order by applied_at desc limit 1), null), null, null, clock_timestamp(), null;

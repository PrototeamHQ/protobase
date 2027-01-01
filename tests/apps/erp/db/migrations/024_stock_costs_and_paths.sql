-- protobase:id 78016d78-d0ef-4002-bfc3-c3427cffd880
-- protobase:version 0.14.2
-- protobase:steps auth=10 two_factor=1 passkeys=2 sign_in_policy=1 staff_sign_in=2 organizations=3
-- protobase:modules {"jobs":{"lastStep":1,"replaceables":{"functions":6}},"limits":{"lastStep":2,"replaceables":{}}}
-- protobase:model 70505540f0dc54b3e71851e0573df940cd80ca04afb644befcb72604a0d929b9
-- protobase:organizations ever-on
-- protobase:custom
-- protobase:breaks-older-code
-- What the ERP keeps of stock beside the stock module (config/stock/): the cost of a moved product, and a location's
-- place in its warehouse as a tree.
alter table inventory.stock_moves add column unit_cost numeric(12, 2);
alter table inventory.locations add column path ltree;

create index locations_path_idx on inventory.locations using gist (path);
create index locations_path_btree_idx on inventory.locations (organization_id, path);

-- protobase:record 78016d78-d0ef-4002-bfc3-c3427cffd880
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
insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql) select '78016d78-d0ef-4002-bfc3-c3427cffd880', 24, '024_stock_costs_and_paths', '0.14.2', coalesce((select model from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select model_hash from migrations.history order by applied_at desc limit 1), '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'), coalesce((select physical from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select decisions from migrations.history order by applied_at desc limit 1), null), null, null, clock_timestamp(), null;

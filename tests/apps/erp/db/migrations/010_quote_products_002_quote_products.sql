-- protobase:id app-module:%40protobase%2Fmodules%2Fquote_products/002_quote_products.sql
-- protobase:version 0.14.2
-- protobase:steps
-- protobase:model 44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a
-- protobase:additive
-- protobase:module {"module":"@protobase/modules/quote_products","version":"0.14.2","step":"002_quote_products.sql","hash":"31eb66c61ec6607116712e7e297b4cf89b0632868eb62b45e495ac34d1bb553b"}
-- protobase:additive
alter table sales.quote_lines add column product_id bigint;
-- `not valid` skips reading the lines there are, under a lock: the column is new, so none of them names a product yet.
-- Every later write is checked.
alter table sales.quote_lines add constraint quote_lines_product_fkey
  foreign key (product_id, organization_id) references catalog.products (id, organization_id) not valid;

create index quote_lines_product_idx on sales.quote_lines (product_id);

-- protobase:record app-module:%40protobase%2Fmodules%2Fquote_products/002_quote_products.sql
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
insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql) select 'app-module:%40protobase%2Fmodules%2Fquote_products/002_quote_products.sql', 10, '010_quote_products_002_quote_products', '0.14.2', coalesce((select model from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select model_hash from migrations.history order by applied_at desc limit 1), '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'), coalesce((select physical from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select decisions from migrations.history order by applied_at desc limit 1), null), true, '2ecab15c6848c0f8704384f3f83c22f63651cb051679c9475f9eb0707cfc4b8e', clock_timestamp(), null;

-- protobase:id app-module:%40protobase%2Fmodules%2Finvoice_products/002_invoice_products.sql
-- protobase:version 0.14.2
-- protobase:steps
-- protobase:model 44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a
-- protobase:breaks-older-code
-- protobase:module {"module":"@protobase/modules/invoice_products","version":"0.14.2","step":"002_invoice_products.sql","hash":"f6c657475537cfc0c5b852ddc631f21de08c48e545e6626c48bdb02f6f48f3d3"}
-- protobase:additive
alter table sales.invoice_lines
  add column product_id bigint,
  add foreign key (product_id, organization_id) references catalog.products (id, organization_id);

create index invoice_lines_product_idx on sales.invoice_lines (product_id);

-- protobase:record app-module:%40protobase%2Fmodules%2Finvoice_products/002_invoice_products.sql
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
insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql) select 'app-module:%40protobase%2Fmodules%2Finvoice_products/002_invoice_products.sql', 7, '007_invoice_products_002_invoice_products', '0.14.2', coalesce((select model from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select model_hash from migrations.history order by applied_at desc limit 1), '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'), coalesce((select physical from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select decisions from migrations.history order by applied_at desc limit 1), null), false, '2e7805c2a176f345e15b9bbe0b5d3f16a07ebb1deb3e56aa5ad7f2665e5a7e0e', clock_timestamp(), null;

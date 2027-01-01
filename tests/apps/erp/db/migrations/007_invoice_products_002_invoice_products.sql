-- protobase:id app-module:%40protobase%2Fmodules%2Finvoice_products/002_invoice_products.sql
-- protobase:version 0.14.2
-- protobase:steps
-- protobase:model 44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a
-- protobase:breaks-older-code
-- protobase:module {"module":"@protobase/modules/invoice_products","version":"0.14.2","step":"002_invoice_products.sql","hash":"2cd84581dd558f4a686ff0cd0ef3a0e85d13d61835a4392bb67e12815bb43915"}
-- protobase:additive
alter table sales.invoice_lines add column product_id bigint;
-- `not valid` skips reading the lines there are, under a lock: the column is new, so none of them names a product yet.
-- Every later write is checked.
alter table sales.invoice_lines add constraint invoice_lines_product_fkey
  foreign key (product_id, organization_id) references catalog.products (id, organization_id) not valid;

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
insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql) select 'app-module:%40protobase%2Fmodules%2Finvoice_products/002_invoice_products.sql', 7, '007_invoice_products_002_invoice_products', '0.14.2', coalesce((select model from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select model_hash from migrations.history order by applied_at desc limit 1), '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'), coalesce((select physical from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select decisions from migrations.history order by applied_at desc limit 1), null), false, '246b90fc381c22a81d2a94ba76f6118e2be86547b93672f16dce04860169d220', clock_timestamp(), null;

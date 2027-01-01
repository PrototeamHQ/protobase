-- protobase:id app-module:%40protobase%2Fmodules%2Forder_invoices/002_order_invoices.sql
-- protobase:version 0.14.2
-- protobase:steps
-- protobase:model 44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a
-- protobase:additive
-- protobase:module {"module":"@protobase/modules/order_invoices","version":"0.14.2","step":"002_order_invoices.sql","hash":"88a9afd3d4edbc737e5108a6b3b4ab686cd0f3df7bdeaa45b372c3c9707a8286"}
-- protobase:additive
alter table sales.invoices add column order_id bigint;
-- `not valid` skips reading the invoices there are, under a lock: the column is new, so none of them names one yet.
-- Every later write is checked.
alter table sales.invoices add constraint invoices_order_fkey
  foreign key (order_id, organization_id) references sales.orders (id, organization_id) not valid;

create index invoices_order_idx on sales.invoices (order_id);

-- An invoice made from an order charges the order's VAT, none when the order charges none, unless it is given a rate of its
-- own. Its name puts it before invoice_apply_vat, which would take the organization's default.
create function sales.invoice_from_order() returns trigger language plpgsql as $$
begin
  select tax_rate_id, coalesce(vat_rate, 0) into new.tax_rate_id, new.vat_rate
  from sales.orders where id = new.order_id and organization_id = new.organization_id;
  return new;
end $$;

create trigger from_order before insert on sales.invoices
  for each row when (new.order_id is not null and new.tax_rate_id is null and new.vat_rate is null)
  execute function sales.invoice_from_order();

-- And it takes the order's lines, unless it was given lines of its own by the time the transaction commits.
create function sales.invoice_takes_order_lines() returns trigger language plpgsql as $$
begin
  if exists (select from sales.invoices where id = new.id) and not exists (select from sales.invoice_lines where invoice_id = new.id) then
    perform sales.copy_lines('sales.order_lines', 'order_id', new.order_id, 'sales.invoice_lines', 'invoice_id', new.id);
  end if;
  return null;
end $$;

create constraint trigger invoice_takes_order_lines after insert on sales.invoices deferrable initially deferred
  for each row when (new.order_id is not null) execute function sales.invoice_takes_order_lines();

-- protobase:record app-module:%40protobase%2Fmodules%2Forder_invoices/002_order_invoices.sql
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
insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql) select 'app-module:%40protobase%2Fmodules%2Forder_invoices/002_order_invoices.sql', 13, '013_order_invoices_002_order_invoices', '0.14.2', coalesce((select model from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select model_hash from migrations.history order by applied_at desc limit 1), '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'), coalesce((select physical from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select decisions from migrations.history order by applied_at desc limit 1), null), true, '8a8657120eee4b4c4201936c9d8c8ba6ae4efa9c4b3a18d279cc99f8e07161a8', clock_timestamp(), null;

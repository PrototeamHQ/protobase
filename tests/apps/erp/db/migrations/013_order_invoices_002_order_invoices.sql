-- protobase:id app-module:%40protobase%2Fmodules%2Forder_invoices/002_order_invoices.sql
-- protobase:version 0.14.2
-- protobase:steps
-- protobase:model 44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a
-- protobase:additive
-- protobase:module {"module":"@protobase/modules/order_invoices","version":"0.14.2","step":"002_order_invoices.sql","hash":"328f7fa324fa2841b617974e789a2049ecf1393084e8e06c7f1280e6eaebdcee"}
-- protobase:additive
alter table sales.invoices add column order_id bigint;
-- `not valid` skips reading the invoices there are, under a lock: the column is new, so none of them names one yet.
-- Every later write is checked.
alter table sales.invoices add constraint invoices_order_fkey
  foreign key (order_id, organization_id) references sales.orders (id, organization_id) not valid;

create index invoices_order_idx on sales.invoices (order_id);

-- An invoice made from an order charges the order's VAT, none when the order charges none, unless it is given a rate of its
-- own. It names the tax rate only while that still has the percentage: one changed since would bring its new percentage.
-- Its name puts it before invoice_apply_vat, which would take the organization's default.
create function sales.invoice_from_order() returns trigger language plpgsql as $$
begin
  select r.id, coalesce(o.vat_rate, 0) into new.tax_rate_id, new.vat_rate
  from sales.orders o
  left join core.tax_rates r on r.id = o.tax_rate_id and r.organization_id = o.organization_id and r.rate = o.vat_rate
  where o.id = new.order_id and o.organization_id = new.organization_id;
  return new;
end $$;

create trigger from_order before insert on sales.invoices
  for each row when (new.order_id is not null and new.tax_rate_id is null and new.vat_rate is null)
  execute function sales.invoice_from_order();

-- And it takes the order's lines, unless it was given lines of its own by the time the transaction commits. Prices in
-- another currency are not its prices, so then it needs lines of its own.
create function sales.invoice_takes_order_lines() returns trigger language plpgsql as $$
begin
  if exists (select from sales.invoices where id = new.id and order_id = new.order_id) and not exists (select from sales.invoice_lines where invoice_id = new.id) then
    if exists (select from sales.invoices c join sales.orders s on s.id = c.order_id where c.id = new.id and c.currency_code <> s.currency_code) then
      raise exception 'The invoice is in another currency than its order, so it needs lines of its own'
        using errcode = 'check_violation', constraint = 'invoices_order_currency', schema = 'sales', table = 'invoices';
    end if;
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
insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql) select 'app-module:%40protobase%2Fmodules%2Forder_invoices/002_order_invoices.sql', 13, '013_order_invoices_002_order_invoices', '0.14.2', coalesce((select model from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select model_hash from migrations.history order by applied_at desc limit 1), '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'), coalesce((select physical from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select decisions from migrations.history order by applied_at desc limit 1), null), true, '4a7d7ad31a2f62a53f63645363b3e773548a31f2635f61bedc76ed77cdf4ff45', clock_timestamp(), null;

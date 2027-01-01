-- protobase:id app-module:%40protobase%2Fmodules%2Fquote_orders/002_quote_orders.sql
-- protobase:version 0.14.2
-- protobase:steps
-- protobase:model 44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a
-- protobase:additive
-- protobase:module {"module":"@protobase/modules/quote_orders","version":"0.14.2","step":"002_quote_orders.sql","hash":"9692efff39623aacb0095713e7e07cddc696ad0d03bd09cacdff769d1aae6b6f"}
-- protobase:additive
alter table sales.orders add column quote_id bigint;
-- `not valid` skips reading the orders there are, under a lock: the column is new, so none of them names one yet.
-- Every later write is checked.
alter table sales.orders add constraint orders_quote_fkey
  foreign key (quote_id, organization_id) references sales.quotes (id, organization_id) not valid;

create index orders_quote_idx on sales.orders (quote_id);

-- An order made from a quote charges the quote's VAT, none when the quote charges none, unless it is given a rate of its
-- own. Its name puts it before order_apply_vat, which would take the organization's default.
create function sales.order_from_quote() returns trigger language plpgsql as $$
begin
  select tax_rate_id, coalesce(vat_rate, 0) into new.tax_rate_id, new.vat_rate
  from sales.quotes where id = new.quote_id and organization_id = new.organization_id;
  return new;
end $$;

create trigger from_quote before insert on sales.orders
  for each row when (new.quote_id is not null and new.tax_rate_id is null and new.vat_rate is null)
  execute function sales.order_from_quote();

-- And it takes the quote's lines, unless it was given lines of its own by the time the transaction commits.
create function sales.order_takes_quote_lines() returns trigger language plpgsql as $$
begin
  if exists (select from sales.orders where id = new.id) and not exists (select from sales.order_lines where order_id = new.id) then
    perform sales.copy_lines('sales.quote_lines', 'quote_id', new.quote_id, 'sales.order_lines', 'order_id', new.id);
  end if;
  return null;
end $$;

create constraint trigger order_takes_quote_lines after insert on sales.orders deferrable initially deferred
  for each row when (new.quote_id is not null) execute function sales.order_takes_quote_lines();

-- protobase:record app-module:%40protobase%2Fmodules%2Fquote_orders/002_quote_orders.sql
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
insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql) select 'app-module:%40protobase%2Fmodules%2Fquote_orders/002_quote_orders.sql', 12, '012_quote_orders_002_quote_orders', '0.14.2', coalesce((select model from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select model_hash from migrations.history order by applied_at desc limit 1), '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'), coalesce((select physical from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select decisions from migrations.history order by applied_at desc limit 1), null), true, '72e79f6bfc48ccc5737c6abe2947d2ac1e72f94da409d5762e82f06345c159eb', clock_timestamp(), null;

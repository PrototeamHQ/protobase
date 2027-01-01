-- protobase:id app-module:%40protobase%2Fmodules%2Fquote_orders/004_chosen_option.sql
-- protobase:version 0.14.2
-- protobase:steps
-- protobase:model 44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a
-- protobase:additive
-- protobase:module {"module":"@protobase/modules/quote_orders","version":"0.14.2","step":"004_chosen_option.sql","hash":"5c748ff9a8cdb290747cbf33c4567992b1ad49be89dd631f40a88acfc43df5d1"}
-- protobase:additive
-- An order takes the lines of the option the customer chose and those in every option. A quote without options gives all
-- its lines, and one with options none chosen gives none, so then the order needs lines of its own.
create or replace function sales.order_takes_quote_lines() returns trigger language plpgsql as $$
declare
  quote sales.quotes;
begin
  if not exists (select from sales.orders where id = new.id and quote_id = new.quote_id) or exists (select from sales.order_lines where order_id = new.id) then
    return null;
  end if;
  select * into quote from sales.quotes where id = new.quote_id;
  if exists (select from sales.orders where id = new.id and currency_code <> quote.currency_code) then
    raise exception 'The order is in another currency than its quote, so it needs lines of its own'
      using errcode = 'check_violation', constraint = 'orders_quote_currency', schema = 'sales', table = 'orders';
  end if;
  if quote.option_count > 0 and quote.chosen_option_id is null then
    raise exception 'The quote has options and none is chosen, so the order needs lines of its own'
      using errcode = 'check_violation', constraint = 'orders_quote_option', schema = 'sales', table = 'orders';
  end if;
  perform sales.copy_lines(
    'sales.quote_lines', array(select id from sales.quote_lines where quote_id = quote.id and (option_id is null or option_id = quote.chosen_option_id)),
    'sales.order_lines', 'order_id', new.id
  );
  return null;
end $$;

-- protobase:record app-module:%40protobase%2Fmodules%2Fquote_orders/004_chosen_option.sql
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
insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql) select 'app-module:%40protobase%2Fmodules%2Fquote_orders/004_chosen_option.sql', 27, '027_quote_orders_004_chosen_option', '0.14.2', coalesce((select model from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select model_hash from migrations.history order by applied_at desc limit 1), '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'), coalesce((select physical from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select decisions from migrations.history order by applied_at desc limit 1), null), true, 'e0e3032d45de278e45a6e8f5c396a01633bcff8e6870880f47c064f3032f4c85', clock_timestamp(), null;

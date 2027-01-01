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

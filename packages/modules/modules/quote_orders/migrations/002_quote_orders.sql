-- protobase:additive
alter table sales.orders add column quote_id bigint;
-- `not valid` skips reading the orders there are, under a lock: the column is new, so none of them names one yet.
-- Every later write is checked.
alter table sales.orders add constraint orders_quote_fkey
  foreign key (quote_id, organization_id) references sales.quotes (id, organization_id) not valid;

create index orders_quote_idx on sales.orders (quote_id);

-- An order made from a quote charges the quote's VAT, none when the quote charges none, unless it is given a rate of its
-- own. It names the tax rate only while that still has the percentage: one changed since would bring its new percentage.
-- Its name puts it before order_apply_vat, which would take the organization's default.
create function sales.order_from_quote() returns trigger language plpgsql as $$
begin
  select r.id, coalesce(q.vat_rate, 0) into new.tax_rate_id, new.vat_rate
  from sales.quotes q
  left join core.tax_rates r on r.id = q.tax_rate_id and r.organization_id = q.organization_id and r.rate = q.vat_rate
  where q.id = new.quote_id and q.organization_id = new.organization_id;
  return new;
end $$;

create trigger from_quote before insert on sales.orders
  for each row when (new.quote_id is not null and new.tax_rate_id is null and new.vat_rate is null)
  execute function sales.order_from_quote();

-- And it takes the quote's lines, unless it was given lines of its own by the time the transaction commits. Prices in
-- another currency are not its prices, so then it needs lines of its own.
create function sales.order_takes_quote_lines() returns trigger language plpgsql as $$
begin
  if exists (select from sales.orders where id = new.id and quote_id = new.quote_id) and not exists (select from sales.order_lines where order_id = new.id) then
    if exists (select from sales.orders c join sales.quotes s on s.id = c.quote_id where c.id = new.id and c.currency_code <> s.currency_code) then
      raise exception 'The order is in another currency than its quote, so it needs lines of its own'
        using errcode = 'check_violation', constraint = 'orders_quote_currency', schema = 'sales', table = 'orders';
    end if;
    perform sales.copy_lines('sales.quote_lines', 'quote_id', new.quote_id, 'sales.order_lines', 'order_id', new.id);
  end if;
  return null;
end $$;

create constraint trigger order_takes_quote_lines after insert on sales.orders deferrable initially deferred
  for each row when (new.quote_id is not null) execute function sales.order_takes_quote_lines();

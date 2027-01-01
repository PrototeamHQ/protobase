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

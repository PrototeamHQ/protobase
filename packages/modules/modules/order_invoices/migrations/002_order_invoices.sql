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

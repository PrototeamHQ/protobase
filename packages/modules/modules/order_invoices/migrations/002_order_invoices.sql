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

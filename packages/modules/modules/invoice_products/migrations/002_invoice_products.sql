-- protobase:additive
alter table sales.invoice_lines add column product_id bigint;
-- `not valid` skips reading the lines there are, under a lock: the column is new, so none of them names a product yet.
-- Every later write is checked.
alter table sales.invoice_lines add constraint invoice_lines_product_fkey
  foreign key (product_id, organization_id) references catalog.products (id, organization_id) not valid;

create index invoice_lines_product_idx on sales.invoice_lines (product_id);

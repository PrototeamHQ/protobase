-- protobase:additive
alter table sales.quote_lines add column product_id bigint;
-- `not valid` skips reading the lines there are, under a lock: the column is new, so none of them names a product yet.
-- Every later write is checked.
alter table sales.quote_lines add constraint quote_lines_product_fkey
  foreign key (product_id, organization_id) references catalog.products (id, organization_id) not valid;

create index quote_lines_product_idx on sales.quote_lines (product_id);

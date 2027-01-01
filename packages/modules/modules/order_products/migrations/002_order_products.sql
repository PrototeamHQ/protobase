-- protobase:additive
alter table sales.order_lines add column product_id bigint;
-- `not valid` skips reading the lines there are, under a lock: the column is new, so none of them names a product yet.
-- Every later write is checked.
alter table sales.order_lines add constraint order_lines_product_fkey
  foreign key (product_id, organization_id) references catalog.products (id, organization_id) not valid;

create index order_lines_product_idx on sales.order_lines (product_id);

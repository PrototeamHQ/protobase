-- protobase:additive
alter table sales.invoice_lines
  add column product_id bigint,
  add foreign key (product_id, organization_id) references catalog.products (id, organization_id);

create index invoice_lines_product_idx on sales.invoice_lines (product_id);

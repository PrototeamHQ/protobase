-- protobase:additive
-- Copies the lines named by `line_ids` to another record: every column both kinds of lines have, so the product of a
-- line and a column an app added to both come along.
create function sales.copy_lines(source regclass, line_ids bigint[], target regclass, target_key text, target_id bigint) returns void language plpgsql as $$
declare
  shared text;
begin
  select string_agg(quote_ident(s.attname), ', ' order by s.attnum) into shared
  from pg_attribute s
  join pg_attribute t on t.attrelid = target and t.attname = s.attname and t.attnum > 0 and not t.attisdropped
  where s.attrelid = source and s.attnum > 0 and not s.attisdropped
    and t.attidentity = '' and t.attgenerated = '' and s.attname not in ('created_at', 'updated_at');
  execute format('insert into %s (%I, %s) select $1, %s from %s where id = any ($2)', target, target_key, shared, shared, source)
    using target_id, line_ids;
end $$;

-- All lines of one record, such as an order's to its invoice.
create or replace function sales.copy_lines(source regclass, source_key text, source_id bigint, target regclass, target_key text, target_id bigint) returns void language plpgsql as $$
declare
  line_ids bigint[];
begin
  execute format('select array_agg(id) from %s where %I = $1', source, source_key) into line_ids using source_id;
  perform sales.copy_lines(source, line_ids, target, target_key, target_id);
end $$;

-- protobase:id 318a4058-6522-4f7c-8290-2fce5ec6caa4
-- protobase:version 0.14.2
-- protobase:steps
-- protobase:model 44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a
-- protobase:custom
-- protobase:breaks-older-code
create table sales.orders (
  id uuid primary key default uuidv7(),
  organization_id integer not null references core.organizations (id),
  number text not null,
  company_id bigint not null references crm.companies (id),
  person_id bigint references crm.people (id),
  owner_id integer not null references core.users (id),
  status text not null check (status in ('draft', 'confirmed', 'picking', 'shipped', 'delivered', 'cancelled')),
  currency_code text not null references core.currencies (code),
  discount_percent numeric(5, 2) not null default 0,
  total numeric(14, 2) not null default 0,
  paid boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, number)
);

create index orders_organization_idx on sales.orders (organization_id, created_at);
create index orders_company_idx on sales.orders (company_id);
create index orders_person_idx on sales.orders (person_id);
create index orders_owner_idx on sales.orders (owner_id);
create index orders_status_idx on sales.orders (organization_id, status);
create index orders_created_idx on sales.orders (created_at);

create table sales.order_lines (
  order_id uuid not null references sales.orders (id),
  line_no integer not null,
  organization_id integer not null references core.organizations (id),
  product_id bigint not null references catalog.products (id),
  description text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12, 2) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (order_id, line_no)
);

create index order_lines_product_idx on sales.order_lines (product_id);
create index order_lines_organization_idx on sales.order_lines (organization_id);
create index orders_total_idx on sales.orders (organization_id, total);
create index orders_paid_idx on sales.orders (organization_id, paid);
create index orders_number_trgm_idx on sales.orders using gin (number gin_trgm_ops);
create index order_lines_line_no_idx on sales.order_lines (organization_id, line_no);

-- Order totals: sum of the lines.
create function sales.refresh_order_totals(ids uuid[]) returns void language sql as $$
  update sales.orders o
  set total = s.total
  from (
    select ord.id, coalesce((select sum(l.quantity * l.unit_price) from sales.order_lines l where l.order_id = ord.id), 0) as total
    from sales.orders ord
    where ord.id = any (ids)
  ) s
  where o.id = s.id and o.total is distinct from s.total
$$;

create function sales.order_lines_inserted() returns trigger language plpgsql as $$
begin
  perform sales.refresh_order_totals(array(select distinct order_id from new_rows));
  return null;
end $$;

create function sales.order_lines_updated() returns trigger language plpgsql as $$
begin
  perform sales.refresh_order_totals(array(select order_id from old_rows union select order_id from new_rows));
  return null;
end $$;

create function sales.order_lines_deleted() returns trigger language plpgsql as $$
begin
  perform sales.refresh_order_totals(array(select distinct order_id from old_rows));
  return null;
end $$;

create trigger order_lines_inserted after insert on sales.order_lines
  referencing new table as new_rows for each statement execute function sales.order_lines_inserted();
create trigger order_lines_updated after update on sales.order_lines
  referencing old table as old_rows new table as new_rows for each statement execute function sales.order_lines_updated();
create trigger order_lines_deleted after delete on sales.order_lines
  referencing old table as old_rows for each statement execute function sales.order_lines_deleted();

-- The order an invoice of the invoices module bills.
alter table sales.invoices add column order_id uuid references sales.orders (id);
create index invoices_order_idx on sales.invoices (order_id);

-- protobase:record 318a4058-6522-4f7c-8290-2fce5ec6caa4
-- The row that records this migration as applied, which the server reads at startup.
create schema if not exists migrations;
create table if not exists migrations.history (
  id text primary key,
  number integer,
  name text not null,
  protobase_version text not null,
  model jsonb not null,
  model_hash text not null,
  physical jsonb not null,
  additive boolean,
  sql_hash text,
  applied_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz
);
create index if not exists history_applied_at on migrations.history (applied_at);
alter table migrations.history add column if not exists decisions jsonb, add column if not exists after_sql text;
insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql) select '318a4058-6522-4f7c-8290-2fce5ec6caa4', 9, '009_sales', '0.14.2', coalesce((select model from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select model_hash from migrations.history order by applied_at desc limit 1), '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'), coalesce((select physical from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select decisions from migrations.history order by applied_at desc limit 1), null), null, null, clock_timestamp(), null;

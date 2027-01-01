-- protobase:id e124b4b0-513b-4f7d-a476-03315026da1d
-- protobase:version 0.14.2
-- protobase:steps
-- protobase:model 44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a
-- protobase:custom
-- protobase:breaks-older-code
create schema hr;

-- Legacy payroll import: uppercase identifiers, kept as-is on purpose.
create table hr."EMP_MASTER" (
  "EMP_ID" integer primary key,
  "ORGANIZATION_ID" integer not null references core.organizations (id),
  "EMP_NAME" varchar(60) not null,
  "DEPT_CD" char(3) not null,
  "HIRE_DT" date not null,
  "SAL_AMT" numeric(10, 2),
  "MGR_ID" integer references hr."EMP_MASTER" ("EMP_ID"),
  "ACTIVE_FLG" char(1) not null default 'Y' check ("ACTIVE_FLG" in ('Y', 'N'))
);

create index "EMP_MASTER_ORG_IDX" on hr."EMP_MASTER" ("ORGANIZATION_ID");
create index "EMP_MASTER_MGR_IDX" on hr."EMP_MASTER" ("MGR_ID");

-- protobase:record e124b4b0-513b-4f7d-a476-03315026da1d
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
insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql) select 'e124b4b0-513b-4f7d-a476-03315026da1d', 17, '017_hr_legacy', '0.14.2', coalesce((select model from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select model_hash from migrations.history order by applied_at desc limit 1), '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a'), coalesce((select physical from migrations.history order by applied_at desc limit 1), '{}'::jsonb), coalesce((select decisions from migrations.history order by applied_at desc limit 1), null), null, null, clock_timestamp(), null;

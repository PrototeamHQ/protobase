import { expect, it } from 'vitest'
import { openSnapshotDb } from '../../../../test-support/sql-snapshot'
import type { Sql } from '../../src/db/connect'
import { exposedFunctions } from '../../src/supabase/source-facts'

// One function anon may execute through PUBLIC alone, one through a role whose privileges it inherits, one through PUBLIC
// beside a role whose privileges it does not inherit, one by its own grant, and one it may not execute; and a
// procedure and an aggregate it may execute through PUBLIC, with a type of the app's and a name that needs quotes,
// and an overload that returns a table of the other's argument type.
const source = `
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
create role exposed_inherited nologin;
create role exposed_not_inherited nologin;
grant exposed_inherited to anon with inherit true;
grant exposed_not_inherited to anon with inherit false;
create function public.by_public() returns integer language sql as 'select 1';
create function public.by_membership(a integer) returns integer language sql as 'select 1';
create function public.by_public_beside_membership() returns integer language sql as 'select 1';
create function public.by_name() returns integer language sql as 'select 1';
create function public.hidden() returns integer language sql as 'select 1';
revoke execute on function public.by_membership(integer), public.by_name(), public.hidden() from public;
grant execute on function public.by_membership(integer) to exposed_inherited;
grant execute on function public.by_public_beside_membership(), public.hidden() to exposed_not_inherited;
grant execute on function public.by_name() to anon;
create type public.level as enum ('low', 'high');
create procedure public.restock(wanted public.level, out done integer) language sql as 'select 1';
create aggregate public."Total"(integer) (sfunc = int4pl, stype = integer);
create function public.by_table() returns table (x integer) language sql as 'select 1';
create function public.by_table(a integer) returns integer language sql as 'select 1';
`

it("lists rpc()'s functions, and grants a role by name each routine it may execute without a grant of its own", async () => {
  const pg = await openSnapshotDb('empty')
  const sql = ((text: TemplateStringsArray, ...params: unknown[]) =>
    pg.query(text.reduce((query, part, index) => `${query}$${index}${part}`), params).then(({ rows }) => rows)) as unknown as Sql

  // Rolled back, since the roles belong to the whole server.
  await pg.exec('begin')
  await pg.exec(source)
  const { names, grants } = await exposedFunctions(sql, [])
  for (const grant of grants) await pg.exec(grant)
  await pg.exec('rollback')

  expect(names).toEqual(['by_membership', 'by_name', 'by_public', 'by_public_beside_membership', 'by_table'])
  expect(grants.filter((grant) => grant.endsWith(' to anon;'))).toEqual([
    'grant execute on routine public."Total"(in integer) to anon;',
    'grant execute on routine public.by_membership(in integer) to anon;',
    'grant execute on routine public.by_public() to anon;',
    'grant execute on routine public.by_public_beside_membership() to anon;',
    'grant execute on routine public.by_table() to anon;',
    'grant execute on routine public.by_table(in integer) to anon;',
    'grant execute on routine public.restock(in public.level) to anon;',
  ])
})

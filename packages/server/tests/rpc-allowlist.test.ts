import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAdmin } from '@protobase/server'
import { noInput, schemaModules } from '@protobase/server/internal'
import { openSnapshotDb, type SnapshotDb } from '../../../test-support/sql-snapshot'

const publishable = 'sb_publishable_rpc_allowlist_test'
const anon = { apikey: publishable, authorization: `Bearer ${publishable}`, 'content-type': 'application/json' }

// Supabase's API roles, two functions the app made before its migrations, each granted to anon by name, a procedure of
// the app's, a function beside an overload that returns a table of its argument type, a function another role owns, and the app's role's defaults: none for PUBLIC in every schema, which it
// took itself, but EXECUTE in the public schema.
const before = `
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
grant usage on schema public to anon, authenticated;
create table public.inventory (id integer primary key, taken boolean not null default false);
insert into public.inventory values (1, false), (2, false);
create function public.add(a integer, b integer) returns integer language sql immutable as $f$ select a + b $f$;
create function public.inventory_count() returns integer language sql security definer set search_path = '' as $f$ select count(*)::int from public.inventory $f$;
grant execute on function public.add(integer, integer), public.inventory_count() to anon;
create procedure public.restock() language sql as $f$ update public.inventory set taken = false $f$;
create function public.overloaded() returns table (x integer) language sql as $f$ select 1 $f$;
create function public.overloaded(a integer) returns integer language sql as $f$ select 1 $f$;
do $$ begin create role rpc_other_owner nologin; exception when duplicate_object then null; end $$;
create function public.owned_elsewhere() returns integer language sql as $f$ select 1 $f$;
alter function public.owned_elsewhere() owner to rpc_other_owner;
alter default privileges revoke execute on functions from public;
alter default privileges in schema public grant execute on functions to public;
`

// A function the app makes after its migrations, which writes past RLS as its owner, granted to no one.
const after = `
create function public.take_inventory_items() returns integer language sql security definer set search_path = '' as $f$
  with taken as (update public.inventory set taken = true where not taken returning 1) select count(*)::int from taken
$f$;
`

describe("rpc() of an app's functions", () => {
  const module = schemaModules.function_privileges
  let pg: SnapshotDb
  let app: Awaited<ReturnType<typeof createAdmin>>
  let read: { before: unknown; after: unknown }

  beforeAll(async () => {
    pg = await openSnapshotDb('empty')
    await pg.exec(before)
    // As `protobase migrate` applies the module's one step with the API on, as the role that owns the functions.
    const unapplied = await module.read(pg.db, noInput)
    await pg.exec(module.steps.map((step) => step.sql(noInput.names)).join('\n'))
    read = { before: unapplied, after: await module.read(pg.db, noInput) }
    await pg.exec(after)
    app = await createAdmin({
      resources: [],
      db: pg.db,
      authenticate: () => ({ user: { id: 'admin', roles: ['admin'] } }),
      files: { storage: false },
      options: { supabaseApi: { rpc: ['add', 'take_inventory_items'] }, apiKeys: { publishable_key: publishable } },
    })
  })

  afterAll(async () => {
    await pg?.close()
  })

  const call = async (name: string, body: object = {}) => {
    const response = await app.request(`/api/sb/rest/v1/rpc/${name}`, { method: 'POST', headers: anon, body: JSON.stringify(body) })
    return { status: response.status, body: await response.json() }
  }

  it('reads the module as applied only once no function nor default of the app\'s role gives PUBLIC EXECUTE', () => {
    expect(read).toEqual({ before: undefined, after: { lastStep: 1, replaceables: {} } })
  })

  it("makes the app's functions and procedures, and those made after the migrations, executable by no one but their owner, leaving another owner's", async () => {
    const [found] = await pg.db.selectNoFrom((eb) => [
      eb.fn<boolean>('has_function_privilege', [eb.val('anon'), eb.val('public.take_inventory_items()'), eb.val('execute')]).as('anon'),
      eb.fn<boolean>('has_function_privilege', [eb.val('authenticated'), eb.val('public.take_inventory_items()'), eb.val('execute')]).as('authenticated'),
    ]).execute()
    expect(found).toEqual({ anon: false, authenticated: false })
    const { rows } = await pg.query<{ name: string; public: boolean }>(`
      select p.proname as name, exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as public
      from pg_proc p where p.pronamespace = 'public'::regnamespace order by 1`)
    expect(rows).toEqual([{ name: 'add', public: false }, { name: 'inventory_count', public: false }, { name: 'overloaded', public: false }, { name: 'overloaded', public: false }, { name: 'owned_elsewhere', public: true }, { name: 'restock', public: false }, { name: 'take_inventory_items', public: false }])
  })

  it('calls a function the config lists, under its grant', async () => {
    expect(await call('add', { a: 1, b: 2 })).toEqual({ status: 200, body: 3 })
  })

  it('answers a function the config does not list as one that does not exist, though anon may execute it', async () => {
    expect(await call('inventory_count')).toEqual({
      status: 404,
      body: {
        code: 'PGRST202',
        details: 'Searched for the function public.inventory_count without parameters or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.',
        hint: null,
        message: 'Could not find the function public.inventory_count without parameters in the schema cache',
      },
    })
  })

  it('refuses a listed function made after the migrations until it is granted, and writes nothing', async () => {
    expect(await call('take_inventory_items')).toMatchObject({ status: 401, body: { code: '42501', message: 'permission denied for function take_inventory_items' } })
    const { rows } = await pg.query<{ taken: number }>('select count(*)::int as taken from public.inventory where taken')
    expect(rows).toEqual([{ taken: 0 }])
    await pg.exec('grant execute on function public.take_inventory_items() to anon')
    expect(await call('take_inventory_items')).toEqual({ status: 200, body: 2 })
  })
})

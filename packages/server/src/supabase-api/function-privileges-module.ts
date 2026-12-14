import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ModuleModel, SchemaModule } from '../schema-modules/schema-module'

/**
 * Takes EXECUTE from PUBLIC, which Postgres gives every new function, on the routines of the `public` schema the
 * migrating role, the app's own, owns, and on every one it makes from then on: only roles that hold it, by a grant to
 * them or to a role they are members of, may call it, such as `anon` and `authenticated` through `/api/sb`. The owner
 * keeps it. Postgres cannot take a default from PUBLIC for one schema only, so the default privileges are the role's
 * in every schema; the framework's own functions need none, being trigger functions or called by the app's own role.
 * A default the role's earlier SQL added for the `public` schema alone, which Postgres adds to the global one, goes
 * too; one it added for another schema stays. Routines another role owns keep their privileges, even when a superuser
 * migrates, and so do that role's defaults.
 *
 * The argument types are marked `in`: without it, `on routine f(integer)` also matches an `f()` that returns
 * `table (x integer)`, and Postgres refuses the two as ambiguous.
 */
export const functionPrivilegesSql = `do $$
declare routine text;
begin
  for routine in select format('public.%I(%s)', p.proname, (select string_agg('in ' || format_type(t.type, null), ', ' order by t.at) from unnest(p.proargtypes) with ordinality t(type, at))) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proowner = (select oid from pg_roles where rolname = current_user) loop
    execute format('revoke execute on routine %s from public', routine);
  end loop;
end $$;
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from public;`

// Whether the migrating role's default privileges on functions, in every schema, leave EXECUTE out of PUBLIC's, none
// it adds for the `public` schema gives it back, and no routine of `public` it owns, procedures included, has it.
const readFunctionPrivileges = async (db: Db): Promise<ModuleModel | undefined> => {
  const { rows } = await sql<{ revoked: boolean }>`select
      exists (
        select 1 from pg_default_acl d
        where d.defaclrole = (select oid from pg_roles where rolname = current_user) and d.defaclnamespace = 0 and d.defaclobjtype = 'f'
          and not exists (select 1 from aclexplode(d.defaclacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')
      )
      and not exists (
        select 1 from pg_default_acl d, aclexplode(d.defaclacl) a
        where d.defaclrole = (select oid from pg_roles where rolname = current_user) and d.defaclnamespace = 'public'::regnamespace
          and d.defaclobjtype = 'f' and a.grantee = 0 and a.privilege_type = 'EXECUTE'
      )
      and not exists (
        select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        where p.pronamespace = 'public'::regnamespace and p.proowner = (select oid from pg_roles where rolname = current_user)
          and a.grantee = 0 and a.privilege_type = 'EXECUTE'
      ) as revoked`.execute(db)
  return rows[0]!.revoked ? { lastStep: 1, replaceables: {} } : undefined
}

/**
 * The functions only roles granted EXECUTE by name may call, for an app that serves the Supabase-compatible API. Never
 * undone: turning the API off keeps the grants as they are.
 */
export const functionPrivilegesModule: SchemaModule = {
  label: "the functions' privileges",
  title: 'Functions only the roles granted EXECUTE by name may call, not PUBLIC',
  steps: [{ step: 1, name: 'revoke_public_execute', title: "PUBLIC's EXECUTE taken from the public schema's functions and from the default privileges", additive: true, sql: () => functionPrivilegesSql }],
  replaceables: [],
  resourceReplaceables: [],
  read: readFunctionPrivileges,
}

import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ModuleModel, SchemaModule } from '../schema-modules/schema-module'

/**
 * Takes EXECUTE from PUBLIC, which Postgres gives every new function, on the functions of the `public` schema, and on
 * every function the migrating role, the app's own, makes from then on: only roles granted one by name may call it,
 * such as `anon` and `authenticated` through `/api/sb`. The owner keeps it. Postgres cannot take a default from PUBLIC
 * for one schema only, so the default privileges are the role's in every schema; the framework's own functions need
 * none, being trigger functions or called by the app's own role.
 */
export const functionPrivilegesSql = `revoke execute on all functions in schema public from public;
alter default privileges revoke execute on functions from public;`

// Whether the migrating role's default privileges on functions, in every schema, leave EXECUTE out of PUBLIC's.
const readFunctionPrivileges = async (db: Db): Promise<ModuleModel | undefined> => {
  const { rows } = await sql<{ revoked: boolean }>`select exists (
      select 1 from pg_default_acl d
      where d.defaclrole = (select oid from pg_roles where rolname = current_user) and d.defaclnamespace = 0 and d.defaclobjtype = 'f'
        and not exists (select 1 from aclexplode(d.defaclacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')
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

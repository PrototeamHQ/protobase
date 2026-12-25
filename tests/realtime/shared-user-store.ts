import { readFile } from 'node:fs/promises'
import { authSchemaMigration, type AdminAuth } from '@protobase/server'
import { supabaseUsersView } from '../../packages/cli/src/supabase/auth-config'
import { sharedUsersMigration } from '../../packages/cli/src/supabase/shared-users-migration'
import { splitDump } from '../../packages/cli/src/supabase/statements'
import type { PostgresDatabase } from '../../test-support/postgres-database'

export { supabaseUsersView }

export const installSharedUserStore = async (database: PostgresDatabase, auth: AdminAuth) => {
  const dump = await readFile(new URL('../../packages/cli/tests/supabase/fixtures/supabase-schema.sql', import.meta.url), 'utf8')
  const users = splitDump(dump).filter((part) => part.kind === 'statement' &&
    /^(CREATE SCHEMA auth;|CREATE TABLE auth\.(users|identities) |ALTER TABLE ONLY auth\.(users|identities)\n)/.test(part.text))
    .map(({ text }) => text).join('\n')
  await database.exec(users)
  const migration = await authSchemaMigration(auth)
  if (migration) await database.exec(migration)
  await database.exec(sharedUsersMigration())
}

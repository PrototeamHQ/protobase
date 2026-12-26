import { describe, expect, it } from 'vitest'
import { importedUsersConfig, sharedUsersConfig, withSupabaseUsers } from './auth-config'

const configFile = `import { defineConfig } from '@protobase/config'

export default defineConfig({
  auth: {
    roles: ['admin'],
  },
})
`

describe('withSupabaseUsers', () => {
  it("adds the import's settings first in the config's auth", () => {
    expect(withSupabaseUsers(configFile, 'protobase.config.ts', importedUsersConfig)).toBe(`import { defineConfig } from '@protobase/config'

export default defineConfig({
  auth: {
    // Supabase's own auth.users as the app's user table, written by \`protobase import supabase\`: every foreign key,
    // trigger and policy naming it keeps working. Its passwords are bcrypt hashes, its ids UUIDs, and its \`role\` the
    // Postgres role, so the app's roles go to a column of their own. No resource may be over a table of auth, where
    // Supabase Auth keeps its sessions, tokens and secrets, and the assistant never reads one.
    tables: { user: { name: 'users', columns: { role: 'app_role' } } },
    users: { metadata: 'raw_user_meta_data', guardedSchemas: ['auth'] },
    passwordHashes: ['bcrypt'],
    generateUserId: 'uuid',
    roles: ['admin'],
  },
})
`)
  })

  it("adds the wizard's settings, a view over auth.users in a schema of the app's own, under create protobase's name", () => {
    expect(withSupabaseUsers(configFile, 'protobase.config.ts', sharedUsersConfig)).toBe(`import { defineConfig } from '@protobase/config'

export default defineConfig({
  auth: {
    // Supabase's users, read through the view app_auth.users over auth.users, written by \`create protobase\`: the app
    // keeps only its own sign-in data, in app_auth, and Supabase's auth schema stays as Supabase set it up. Their
    // passwords are bcrypt hashes, their ids UUIDs, and \`role\` in auth.users the Postgres role, so the app's roles go to a
    // column of their own. No resource may be over a table of auth, where Supabase Auth keeps its sessions, tokens and
    // secrets, and the assistant never reads one.
    schema: 'app_auth',
    tables: { user: { name: 'users', columns: { role: 'app_role' } } },
    users: { metadata: 'raw_user_meta_data', guardedSchemas: ['auth'], keyTable: { schema: 'auth', table: 'users' }, accessChanges: [{ schema: 'auth', table: 'users', columns: ['banned_until', 'deleted_at', 'email', 'is_anonymous'] }, { schema: 'app_auth', table: 'user_extra', columns: ['app_role', 'banned', 'ban_expires'] }] },
    passwordHashes: ['bcrypt'],
    generateUserId: 'uuid',
    roles: ['admin'],
  },
})
`)
  })

  it('adds an auth of the settings to a config without one, sign-in being on by default', () => {
    expect(withSupabaseUsers("export default { timezone: 'UTC' }\n", 'protobase.config.ts', importedUsersConfig)).toBe(
      "export default { timezone: 'UTC', auth: { tables: { user: { name: 'users', columns: { role: 'app_role' } } }, users: { metadata: 'raw_user_meta_data', guardedSchemas: ['auth'] }, passwordHashes: ['bcrypt'], generateUserId: 'uuid' } }\n",
    )
  })

  it("puts the import's user table first in the config's own tables, keeping its prefix and other tables", () => {
    expect(withSupabaseUsers(configFile.replace("roles: ['admin'],", "tables: { prefix: 'app_' },"), 'protobase.config.ts', importedUsersConfig)).toBe(`import { defineConfig } from '@protobase/config'

export default defineConfig({
  auth: {
    // Supabase's own auth.users as the app's user table, written by \`protobase import supabase\`: every foreign key,
    // trigger and policy naming it keeps working. Its passwords are bcrypt hashes, its ids UUIDs, and its \`role\` the
    // Postgres role, so the app's roles go to a column of their own. No resource may be over a table of auth, where
    // Supabase Auth keeps its sessions, tokens and secrets, and the assistant never reads one.
    users: { metadata: 'raw_user_meta_data', guardedSchemas: ['auth'] },
    passwordHashes: ['bcrypt'],
    generateUserId: 'uuid',
    tables: { user: { name: 'users', columns: { role: 'app_role' } }, prefix: 'app_' },
  },
})
`)
    expect(withSupabaseUsers('export default { auth: { tables: {} } }\n', 'protobase.config.ts', importedUsersConfig)).toContain("tables: { user: { name: 'users', columns: { role: 'app_role' } } }")
  })

  it('fails, naming the settings, when the config names the user table itself or its tables are not an object', () => {
    expect(() => withSupabaseUsers("export default { auth: { tables: { user: { name: 'people' } } } }\n", 'protobase.config.ts', importedUsersConfig)).toThrow('must export a config with an `auth')
    expect(() => withSupabaseUsers('export default { auth: { tables: names } }\n', 'protobase.config.ts', importedUsersConfig)).toThrow('must export a config with an `auth')
  })

  it('fails, naming the settings, unless it can see the config and its auth is an object', () => {
    expect(() => withSupabaseUsers('export default { auth: false }\n', 'protobase.config.ts', sharedUsersConfig)).toThrow(/protobase.config.ts must export a config with an `auth: \{ ... \}` object: .*"keyTable":\{"schema":"auth","table":"users"\}/)
    expect(() => withSupabaseUsers("import project from './project'\nexport default project\n", 'protobase.config.ts', importedUsersConfig)).toThrow('must export a config with an `auth')
  })
})

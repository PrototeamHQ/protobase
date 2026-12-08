import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { configModules } from '../config/project-modules'
import { loadMigrationConfig } from '../migration/load-project'
import { organizationRefusals } from '../migration/snapshot/auth-difference'
import { authTarget } from '../migration/snapshot/auth-target'
import { recordMigration } from '../migration/snapshot/run-migration'
import { readSnapshot, writeSnapshot, type Snapshot } from '../migration/snapshot/snapshot-file'
import { protobaseVersion } from '../version/version'
import { planAuthConfig, sharedUsersConfig, sharedUsersSchema } from './auth-config'
import { writeMigration } from './migration-files'
import { sharedUsersMigration } from './shared-users-migration'
import { freshMigrationConfig } from './load-phase'
import { authStoreMigrations, removeStoreMigrations } from './store-migrations'

// Supabase's users are there before any store of Protobase's own, and the conversion removes the snapshot that may
// record organizations on already: organizations on need what turning them on over users there needs, and what the
// snapshot says of them still holds, checked before anything changes, so a refusal leaves the project as it was.
const refuseOrganizations = async (projectDir: string, snapshot: Snapshot | undefined) => {
  const target = await authTarget(await freshMigrationConfig(projectDir))
  if (!target) return
  const shared = { ...target, names: { ...target.names, users: { ...target.names.users, keyTable: { schema: sharedUsersSchema, table: 'users' } } } }
  const refusals = [...new Set([...organizationRefusals(undefined, shared), ...organizationRefusals(snapshot, shared)])]
  if (refusals.length > 0) throw new Error(refusals.join('; '))
}

// The snapshot started again for Supabase's users, with what the removed one recorded of organizations: whether they
// were ever on, and its default organization while the config gives none.
const keepOrganizations = async (projectDir: string, removed: Snapshot | undefined) => {
  const started = await readSnapshot(projectDir)
  if (!started || !removed) return
  const before = removed.decisions.organizations
  const now = started.decisions.organizations
  const organizations = { everOn: before.everOn || now.everOn, defaultOrganization: now.defaultOrganization ?? before.defaultOrganization }
  await writeSnapshot(projectDir, { ...started, decisions: { ...started.decisions, organizations } })
}

/**
 * Signs the project in `projectDir`, made on a Supabase database, in on Supabase's own users, changing nothing in
 * Supabase's `auth` schema: points its Better Auth setup at a view over auth.users in a schema of its own, removes the
 * migrations of Protobase's own user table and the snapshot that records it, records in a snapshot started again
 * Better Auth's tables in that schema, with what the removed one recorded of organizations, and writes, in
 * `db/migrations`, the view, its side table and trigger, and the users' accounts with their Supabase passwords and
 * social providers. It only reads the database, which the project's auth keeps a connection pool open on, so the
 * process must end itself.
 */
export const useSupabaseUsers = async (projectDir: string, out: (text: string) => void) => {
  const migrationsDir = path.join(projectDir, 'db', 'migrations')
  const authConfig = await planAuthConfig(projectDir, sharedUsersConfig)
  const storeMigrations = await authStoreMigrations(migrationsDir)
  const relative = (to: string) => path.relative(projectDir, to)

  const removed = await readSnapshot(projectDir)
  await refuseOrganizations(projectDir, removed)
  await removeStoreMigrations(projectDir, migrationsDir, storeMigrations)
  await mkdir(migrationsDir, { recursive: true })
  await authConfig.write()
  if (storeMigrations.length > 0) out(`removed ${storeMigrations.length} migrations of Protobase's own user table: Supabase's users replace it\n`)
  out(`pointed ${relative(authConfig.file)} at ${sharedUsersSchema}.users, a view over auth.users\n`)

  // Better Auth's tables and the schema modules the config needs, such as the limits schema sign-in counts its tries in,
  // recorded as `protobase migration` does; `protobase migrate` makes them before the view's migration.
  const config = await loadMigrationConfig(projectDir)
  const recorded = await recordMigration({ projectDir, dir: migrationsDir, auth: await authTarget(config), modules: await configModules(config), database: undefined, protobaseVersion, newId: randomUUID })
  await keepOrganizations(projectDir, removed)
  if (recorded.snapshot) out(`recorded in ${relative(recorded.snapshot)} Better Auth's tables in ${sharedUsersSchema}, pointing at auth.users, and the schema modules the config needs, which \`protobase migrate\` makes\n`)
  const usersFile = await writeMigration(migrationsDir, 'supabase_users', sharedUsersMigration())
  out(`wrote ${relative(path.join(migrationsDir, usersFile))}, the view over auth.users and the users' accounts with their Supabase passwords and social providers\n`)
}

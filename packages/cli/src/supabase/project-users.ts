import { randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { loadConfigOrganizations } from '../auth/config-organizations'
import { configModules } from '../config/project-modules'
import { writeAuthMigration } from '../auth/write-migration'
import { loadMigrationConfig } from '../migration/load-project'
import { organizationRefusals } from '../migration/snapshot/auth-difference'
import { authTarget } from '../migration/snapshot/auth-target'
import { recordMigration } from '../migration/snapshot/run-migration'
import { readSnapshot, snapshotFile } from '../migration/snapshot/snapshot-file'
import { loadProjectAuth } from '../users/load-auth'
import { protobaseVersion } from '../version/version'
import { planAuthConfig, sharedUsersConfig, sharedUsersSchema } from './auth-config'
import { writeMigration } from './migration-files'
import { sharedUsersMigration } from './shared-users-migration'
import { freshMigrationConfig } from './load-phase'
import { authStoreMigrations, removeStoreMigrations } from './store-migrations'

// Supabase's users are there before any store of Protobase's own, and the conversion removes the snapshot that may
// record organizations on already: organizations on need what turning them on over users there needs, and what the
// snapshot says of them still holds, checked before anything changes, so a refusal leaves the project as it was. The
// store started again records organizations as the config has them, so a snapshot that had them on while the config
// has them off is refused, as the conversion would lose that.
const refuseOrganizations = async (projectDir: string) => {
  const snapshot = await readSnapshot(projectDir)
  const target = await authTarget(await freshMigrationConfig(projectDir))
  if (!target) return
  if (snapshot?.decisions.organizations.everOn && !target.organizationsOn) {
    throw new Error(`${snapshotFile} records organizations on before, which signing in on Supabase's users would lose while the config has them off: turn them on in the config first`)
  }
  const shared = { ...target, names: { ...target.names, users: { ...target.names.users, keyTable: { schema: sharedUsersSchema, table: 'users' } } } }
  const refusals = [...new Set([...organizationRefusals(undefined, shared), ...organizationRefusals(snapshot, shared)])]
  if (refusals.length > 0) throw new Error(refusals.join('; '))
}

/**
 * Signs the project in `projectDir`, made on a Supabase database, in on Supabase's own users, changing nothing in
 * Supabase's `auth` schema: points its Better Auth setup at a view over auth.users in a schema of its own, removes the
 * migrations of Protobase's own user table, and writes, in `db/migrations`, Better Auth's tables in that schema, then
 * the view, its side table and trigger, and the users' accounts with their Supabase passwords and social providers. It
 * only reads the database, which the project's auth keeps a connection pool open on, so the process must end itself.
 */
export const useSupabaseUsers = async (projectDir: string, out: (text: string) => void) => {
  const migrationsDir = path.join(projectDir, 'db', 'migrations')
  const authConfig = await planAuthConfig(projectDir, sharedUsersConfig)
  const storeMigrations = await authStoreMigrations(migrationsDir)
  const relative = (to: string) => path.relative(projectDir, to)

  await refuseOrganizations(projectDir)
  await removeStoreMigrations(projectDir, migrationsDir, storeMigrations)
  await mkdir(migrationsDir, { recursive: true })
  await authConfig.write()
  if (storeMigrations.length > 0) out(`removed ${storeMigrations.length} migrations of Protobase's own user table: Supabase's users replace it\n`)
  out(`pointed ${relative(authConfig.file)} at ${sharedUsersSchema}.users, a view over auth.users\n`)

  const organizations = await loadConfigOrganizations(projectDir)
  const authFile = await writeAuthMigration({ auth: await loadProjectAuth(projectDir), projectDir, dir: migrationsDir, name: 'auth', writer: 'create protobase', organizations })
  if (authFile) out(`wrote ${relative(authFile)}, Better Auth's tables in ${sharedUsersSchema}, pointing at auth.users\n`)
  const usersFile = await writeMigration(migrationsDir, 'supabase_users', sharedUsersMigration())
  out(`wrote ${relative(path.join(migrationsDir, usersFile))}, the view over auth.users and the users' accounts with their Supabase passwords and social providers\n`)

  // The schema modules the config needs, such as the limits schema sign-in counts its tries in, which went with the
  // snapshot: recorded in it again as `protobase migration` does.
  const config = await loadMigrationConfig(projectDir)
  const recorded = await recordMigration({ projectDir, dir: migrationsDir, auth: await authTarget(config), modules: await configModules(config), database: undefined, protobaseVersion, newId: randomUUID })
  if (recorded.snapshot) out(`recorded in ${relative(recorded.snapshot)} the schema modules the config needs, such as the limits schema the sign-in limits count in, which \`protobase migrate\` makes\n`)
}

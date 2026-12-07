import { randomUUID } from 'node:crypto'
import { authSchemaMigration, type AdminAuth } from '@protobase/server'
import { keptStoreModules, latestSteps, organizationsInput, plainStoreDb, recordsRuntimeModel, runtimeModel, storeModel, storeNames, type OrganizationsInput } from '@protobase/server/internal'
import { authRefusals, customHint, organizationRefusals } from '../migration/snapshot/auth-difference'
import { organizationsNow } from '../migration/snapshot/auth-target'
import { moduleChanges } from '../migration/snapshot/module-changes'
import { refuseInconsistent } from '../migration/snapshot/consistency'
import { readMigrationFiles } from '../migration/snapshot/migration-files'
import { readSnapshot, snapshotFile } from '../migration/snapshot/snapshot-file'
import { writeMigrationFile } from '../migration/snapshot/write-file'
import { protobaseVersion } from '../version/version'
import { currentStoreText, migrationText, recordOnlyText } from './migration-file'

export type WriteAuthMigrationOptions = {
  auth: AdminAuth
  /** The project's folder, which holds `protobase.snapshot.json`. */
  projectDir: string
  dir: string
  name: string
  /** The command the file names as its writer, `protobase auth migration` by default. */
  writer?: string
  /**
   * The config's default organization and the role of the users there already (`loadConfigOrganizations`), which the
   * config keeps while organizations are off and `auth` then lacks; `auth`'s own by default.
   */
  organizations?: OrganizationsInput
}

/**
 * Writes the auth schema changes the database still needs as the next migration in `dir`, and returns its path;
 * `undefined` when the database is current. The changes are found by comparing the database with what Better Auth
 * needs, so the project's earlier migrations must be applied to it first. The file brings the store to every step of
 * this version, so the project's snapshot, started here when it has none, ends at it with the store there, and
 * `protobase migration` goes on from it. A project without a snapshot whose store is current, such as one whose auth
 * migrations came before the snapshot, gets a file without statements that starts it; one whose store is current but
 * not in the database's record of migrations, as before the record, a file that only records it.
 */
export const writeAuthMigration = async ({ auth, projectDir, dir, name, writer, organizations }: WriteAuthMigrationOptions) => {
  const snapshot = await readSnapshot(projectDir)
  refuseInconsistent(snapshot, await readMigrationFiles(dir))
  const names = storeNames(auth)
  const target = { names, organizationsOn: Boolean(auth.organizations), organizations: organizations ?? organizationsInput(auth.organizations?.options) }
  // Turning a module off asks what becomes of its tables, and on again checks the rows they kept: `protobase migration`
  // does both, even where the database records the config's model already, as after `protobase-serve migrate-release`.
  const changes = moduleChanges(snapshot, target)
  const switched = [...changes.off.map(({ module }) => `${module} off`), ...changes.revived.map(({ module }) => `${module} on again`)]
  if (switched.length > 0) throw new Error(`The config turns ${switched.join(', ')} since ${snapshotFile}: write that migration with \`protobase migration\``)
  const unset = organizationRefusals(snapshot, target)
  if (unset.length > 0) throw new Error(unset.join('; '))
  const sql = await authSchemaMigration(auth)
  const unrecorded = sql === undefined && !(await recordsRuntimeModel(plainStoreDb(auth), runtimeModel(auth, {})))
  if (sql === undefined && snapshot && !unrecorded) return
  // The record takes the config's names: a name or type the snapshot has otherwise is a migration of the project's own.
  const refusals = authRefusals(snapshot, target)
  if (refusals.length > 0) throw new Error(`${refusals.join('; ')}. ${customHint}`)
  // A first snapshot keeps the modules that are off but whose tables the store has.
  const kept = snapshot ? [] : await keptStoreModules(auth)
  const decisions = snapshot ? undefined : { modules: { kept, archived: [] }, organizations: { everOn: kept.some(({ module }) => module === 'organizations'), defaultOrganization: target.organizations?.default ?? null } }
  const draft = { previous: snapshot, auth: storeModel(names, latestSteps(names.names.modules)), modules: snapshot?.model.modules, organizations: organizationsNow(target), protobaseVersion, ...(decisions && { decisions }) }
  const body = sql !== undefined ? migrationText(sql, writer) : snapshot ? recordOnlyText(writer) : currentStoreText(writer)
  return writeMigrationFile(projectDir, dir, { name, body, additive: true, inheritsModules: true }, draft, randomUUID())
}

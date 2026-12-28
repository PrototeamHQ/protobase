import { modelFiles, readMigrationFiles } from '../migration/snapshot/migration-files'
import { nextSnapshot } from '../migration/snapshot/next-snapshot'
import { readSnapshotJson, removeSnapshot, snapshotFile, writeSnapshot, type Snapshot } from '../migration/snapshot/snapshot-file'

// A new project's snapshot records Protobase's own user table, `auth.user`, and the tables pointing at it. An import
// makes Supabase's auth.users the user table instead, with Better Auth's other tables recorded next to it once its
// rows are loaded. Clear the framework model before any of its steps is applied.

/**
 * Refuses, as the snapshot in `projectDir` records the auth store, a migration of `dir` that states its model, such as
 * a rename written by hand, which the store started again would not match. Run before the import writes anything.
 */
export const refuseStoreRemoval = async (projectDir: string, dir: string) => {
  const snapshot = (await readSnapshotJson(projectDir)) as Snapshot | undefined
  if (!snapshot?.model.auth) return
  const stating = modelFiles(await readMigrationFiles(dir)).map(({ file }) => file)
  if (stating.length > 0) throw new Error(`${stating.join(', ')} ${stating.length === 1 ? 'states' : 'state'} the model of the auth store Supabase's users replace; delete ${stating.length === 1 ? 'it' : 'them'} first, with what ${stating.length === 1 ? 'it changed' : 'they changed'} in ${snapshotFile}`)
}

/**
 * Clears the framework model recorded for the replaced auth store. App modules keep their installation records while
 * the import applies SQL and records the framework model again.
 */
export const removeStoreSnapshot = async (projectDir: string, dir: string) => {
  await refuseStoreRemoval(projectDir, dir)
  const snapshot = (await readSnapshotJson(projectDir)) as Snapshot | undefined
  if (!snapshot?.model.auth) return
  const appModules = snapshot.decisions.appModules
  if (!Object.keys(appModules ?? {}).length) {
    await removeSnapshot(projectDir)
    return
  }
  const reset = nextSnapshot(undefined, undefined, undefined, { on: false }, { id: snapshot.endsAt.id }, snapshot.protobaseVersion)
  await writeSnapshot(projectDir, { ...reset, decisions: { ...reset.decisions, appModules } })
}

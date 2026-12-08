import { modelFiles, readMigrationFiles } from '../migration/snapshot/migration-files'
import { readSnapshotJson, removeSnapshot, snapshotFile, type Snapshot } from '../migration/snapshot/snapshot-file'

// A new project's snapshot records Protobase's own user table, `auth.user`, and the tables pointing at it. An import
// makes Supabase's auth.users the user table instead, with Better Auth's other tables recorded next to it once its
// rows are loaded, so that snapshot goes, before any of its steps is applied.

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
 * Deletes the snapshot of the project in `projectDir` when it records the auth store, so `migrate` applies the import's
 * files alone until the auth store's steps recorded next start it again with the rest of the config. Refuses first, as
 * `refuseStoreRemoval` does, deleting nothing.
 */
export const removeStoreSnapshot = async (projectDir: string, dir: string) => {
  await refuseStoreRemoval(projectDir, dir)
  const snapshot = (await readSnapshotJson(projectDir)) as Snapshot | undefined
  if (snapshot?.model.auth) await removeSnapshot(projectDir)
}

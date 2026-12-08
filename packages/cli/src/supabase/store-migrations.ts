import { existsSync } from 'node:fs'
import { readdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { authMigrationTitle } from '../auth/migration-file'
import { breaksOlderCodeLine } from '../migration/older-code/refusal'
import { modelFiles, readMigrationFiles, type MigrationFile } from '../migration/snapshot/migration-files'
import { readSnapshotJson, removeSnapshot, snapshotFile, type Snapshot } from '../migration/snapshot/snapshot-file'

// A new project's migrations make Protobase's own user table, `auth.user`, and the tables pointing at it. An import
// makes Supabase's auth.users the user table instead, with Better Auth's other tables planned next to it once its
// rows are loaded, so those migrations go, before any of them is applied.

const headerLine = /^-- protobase:[a-z-]+(?: .*)?$/

// The line the files of the framework's schema an earlier `protobase migration` wrote open with, under their header,
// such as those the scratch app still has until they are deleted, which removes this.
const earlierIntro = `-- Written by \`protobase migration\` from the config and ${snapshotFile}; applied with the project's other migrations.\n`

/**
 * Whether `text` opens with the auth migration's title, after what Protobase starts a file with: the `-- protobase:`
 * lines, the intro an earlier `protobase migration` wrote, and the note of one that breaks older code, which ends at a
 * blank line.
 */
const isAuthMigration = (text: string) => {
  const lines = text.replaceAll('\r\n', '\n').split('\n')
  const body = lines.slice(lines.findIndex((row) => !headerLine.test(row))).join('\n')
  const afterIntro = body.startsWith(earlierIntro) ? body.slice(earlierIntro.length).trimStart() : body
  const rest = afterIntro.startsWith(breaksOlderCodeLine) ? afterIntro.slice(afterIntro.indexOf('\n\n') + 2).trimStart() : afterIntro
  return rest.startsWith(`-- ${authMigrationTitle}`)
}

/** The migrations in `dir` that `protobase auth migration` or `protobase migration` wrote for the auth schema. */
export const authStoreMigrations = async (dir: string) => {
  if (!existsSync(dir)) return []
  const files = (await readdir(dir)).filter((file) => file.endsWith('.sql')).sort()
  const found: string[] = []
  for (const file of files) if (isAuthMigration(await readFile(path.join(dir, file), 'utf8'))) found.push(file)
  return found
}

// `protobase migration` names a file after its sections, the auth store's first: one named anything but `auth` after
// its number also holds other features' statements, which removing it would lose.
const authOnly = /^\d+_auth\.sql$/

// The limits schema's own migration holds counts and single-use keys only, which the import keeps none of: it goes with the snapshot,
// and the next `protobase migration` writes the limits schema again from the config. A custom migration of the same
// name holds the developer's own statements, so it stays, and refuses the removal as any kept migration does.
const limitsOnly = /^\d+_limits\.sql$/

/** The rate limits' migrations Protobase wrote in `migrations` that go with the auth store's `files` and the snapshot. */
const limitsMigrations = (migrations: MigrationFile[], files: string[]) => {
  const headed = migrations.some(({ file, header }) => header && files.includes(file))
  if (!headed) return []
  return migrations.filter(({ file, header }) => header && !header.custom && limitsOnly.test(file)).map(({ file }) => file)
}

/**
 * Refuses when one of `files`, the auth store's migrations of `dir`, that Protobase wrote holds other features'
 * statements too; when Protobase wrote one of them and one of the migrations that stay, since removing the store from
 * the snapshot with the first leaves no snapshot ending at the second; and, as the snapshot in `projectDir` records the
 * store, when a migration that stays states its model, such as a rename written by hand, which the store started again
 * would not match. Run before the import writes anything.
 */
export const refuseStoreRemoval = async (projectDir: string, dir: string, files: string[]) => {
  const migrations = await readMigrationFiles(dir)
  const mixed = migrations.filter(({ file, header }) => header && files.includes(file) && !authOnly.test(file)).map(({ file }) => file)
  if (mixed.length > 0) throw new Error(`${mixed.join(', ')} ${mixed.length === 1 ? 'holds' : 'hold'} other features' statements next to the auth migrations Supabase's users replace; move them to a migration of their own first, leaving the auth statements in a file named \`<number>_auth.sql\``)
  const headed = migrations.some(({ file, header }) => header && files.includes(file))
  const removed = [...files, ...limitsMigrations(migrations, files)]
  const kept = migrations.filter(({ file, header }) => header && !removed.includes(file)).map(({ file }) => file)
  if (headed && kept.length > 0) throw new Error(`${kept.join(', ')} ${kept.length === 1 ? 'was' : 'were'} written by \`protobase migration\` after the auth migrations Supabase's users replace; delete ${kept.length === 1 ? 'it' : 'them'} first, with what ${kept.length === 1 ? 'it changed' : 'they changed'} in ${snapshotFile}`)
  const snapshot = (await readSnapshotJson(projectDir)) as Snapshot | undefined
  const stating = modelFiles(migrations).filter(({ file }) => !removed.includes(file)).map(({ file }) => file)
  if (snapshot?.model.auth && stating.length > 0) throw new Error(`${stating.join(', ')} ${stating.length === 1 ? 'states' : 'state'} the model of the auth store Supabase's users replace; delete ${stating.length === 1 ? 'it' : 'them'} first, with what ${stating.length === 1 ? 'it changed' : 'they changed'} in ${snapshotFile}`)
}

/**
 * Deletes `files`, the auth store's migrations of `dir`, with the `.after.sql` each runs once it commits and the rate
 * limits' migrations, and, when Protobase wrote one of them or the project's snapshot records the store, the snapshot,
 * so `migrate` applies the import's files alone until the auth store's steps recorded next start it again with the
 * rest of the config. Refuses first, as `refuseStoreRemoval` does, deleting nothing.
 */
export const removeStoreMigrations = async (projectDir: string, dir: string, files: string[]) => {
  await refuseStoreRemoval(projectDir, dir, files)
  const migrations = await readMigrationFiles(dir)
  const headed = migrations.some(({ file, header }) => header && files.includes(file))
  const snapshot = (await readSnapshotJson(projectDir)) as Snapshot | undefined
  for (const file of [...files, ...limitsMigrations(migrations, files)]) {
    await rm(path.join(dir, file))
    await rm(path.join(dir, file.replace(/\.sql$/, '.after.sql')), { force: true })
  }
  if (snapshot && (headed || snapshot.model.auth)) await removeSnapshot(projectDir)
}

import { existsSync } from 'node:fs'
import { readdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { authMigrationTitle } from '../auth/migration-file'
import { breaksOlderCodeLine } from '../migration/older-code/refusal'
import { readMigrationFiles, type MigrationFile } from '../migration/snapshot/migration-files'
import { authIntro } from '../migration/snapshot/run-migration'
import { removeSnapshot, snapshotFile } from '../migration/snapshot/snapshot-file'

// A new project's migrations make Protobase's own user table, `auth.user`, and the tables pointing at it. An import
// makes Supabase's auth.users the user table instead, with Better Auth's other tables planned next to it once its
// rows are loaded, so those migrations go, before any of them is applied.

const headerLine = /^-- protobase:[a-z-]+(?: .*)?$/

/**
 * Whether `text` opens with the auth migration's title, after what Protobase starts a file with: the `-- protobase:`
 * lines, `protobase migration`'s intro, and the note of one that breaks older code, which ends at a blank line.
 */
const isAuthMigration = (text: string) => {
  const lines = text.replaceAll('\r\n', '\n').split('\n')
  const body = lines.slice(lines.findIndex((row) => !headerLine.test(row))).join('\n')
  const afterIntro = body.startsWith(authIntro) ? body.slice(authIntro.length).trimStart() : body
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
 * statements too, or when Protobase wrote one of them and one of the migrations that stay, since removing the snapshot
 * with the first leaves no snapshot ending at the second.
 */
export const refuseStoreRemoval = async (dir: string, files: string[]) => {
  const migrations = await readMigrationFiles(dir)
  const mixed = migrations.filter(({ file, header }) => header && files.includes(file) && !authOnly.test(file)).map(({ file }) => file)
  if (mixed.length > 0) throw new Error(`${mixed.join(', ')} ${mixed.length === 1 ? 'holds' : 'hold'} other features' statements next to the auth migrations Supabase's users replace; move them to a migration of their own first, leaving the auth statements in a file named \`<number>_auth.sql\``)
  const headed = migrations.some(({ file, header }) => header && files.includes(file))
  const limits = limitsMigrations(migrations, files)
  const kept = migrations.filter(({ file, header }) => header && !files.includes(file) && !limits.includes(file)).map(({ file }) => file)
  if (headed && kept.length > 0) throw new Error(`${kept.join(', ')} ${kept.length === 1 ? 'was' : 'were'} written by \`protobase migration\` after the auth migrations Supabase's users replace; delete ${kept.length === 1 ? 'it' : 'them'} first, with what ${kept.length === 1 ? 'it changed' : 'they changed'} in ${snapshotFile}`)
}

/**
 * Deletes `files`, the auth store's migrations of `dir`, with the `.after.sql` each runs once it commits, and, when
 * Protobase wrote one of them, the project's snapshot, which describes the store they made, with the rate limits'
 * migrations; the auth migration written next starts it again. Refuses first, as `refuseStoreRemoval` does, deleting
 * nothing.
 */
export const removeStoreMigrations = async (projectDir: string, dir: string, files: string[]) => {
  await refuseStoreRemoval(dir, files)
  const migrations = await readMigrationFiles(dir)
  const headed = migrations.some(({ file, header }) => header && files.includes(file))
  for (const file of [...files, ...limitsMigrations(migrations, files)]) {
    await rm(path.join(dir, file))
    await rm(path.join(dir, file.replace(/\.sql$/, '.after.sql')), { force: true })
  }
  if (headed && existsSync(path.join(projectDir, snapshotFile))) await removeSnapshot(projectDir)
}

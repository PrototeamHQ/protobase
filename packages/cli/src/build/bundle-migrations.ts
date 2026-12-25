import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, rename, rm, rmdir } from 'node:fs/promises'
import path from 'node:path'
import { bundleMigrations } from '../bundle/manifest'
import { snapshotFile } from '../migration/snapshot/snapshot-file'

// The folder `protobase migration` writes to by default.
export const projectMigrations = 'db/migrations'

// Copies the project's db/migrations/*.sql, and nothing else of that folder, into the bundle for the serve runtime's
// `migrate`, with the project's protobase.snapshot.json, which records the framework's steps `migrate` applies with
// them; returns the manifest's `migrations`, or undefined for a project with neither.
export const copyMigrations = async ({ projectDir, outDir }: { projectDir: string; outDir: string }) => {
  const source = path.join(projectDir, projectMigrations)
  const snapshot = path.join(projectDir, snapshotFile)
  if (!existsSync(source) && !existsSync(snapshot)) return undefined
  const target = path.join(outDir, bundleMigrations)
  await mkdir(target, { recursive: true })
  const files = existsSync(source) ? (await readdir(source, { withFileTypes: true })).filter((entry) => entry.isFile() && entry.name.endsWith('.sql')) : []
  for (const file of files) await copyFile(path.join(source, file.name), path.join(target, file.name))
  if (existsSync(snapshot)) await copyFile(snapshot, path.join(target, snapshotFile))
  return bundleMigrations
}

/** Validate the copied bytes before replacing any migrations in the output. */
export const checkedBundleMigrations = async (
  { projectDir, outDir, replace }: { projectDir: string; outDir: string; replace: boolean },
  check: (migrationDir: string) => Promise<void>,
) => {
  const created = await mkdir(outDir, { recursive: true })
  try {
    const staging = await mkdtemp(path.join(outDir, '.protobase-migrations-'))
    try {
      const migrations = await copyMigrations({ projectDir, outDir: staging })
      const copied = path.join(staging, bundleMigrations)
      await check(copied)
      const target = path.join(outDir, bundleMigrations)
      if (replace) await rm(target, { recursive: true })
      if (migrations) await rename(copied, target)
      return migrations
    } finally {
      await rm(staging, { recursive: true, force: true })
    }
  } catch (error) {
    if (created) await rmdir(outDir).catch(() => {})
    throw error
  }
}

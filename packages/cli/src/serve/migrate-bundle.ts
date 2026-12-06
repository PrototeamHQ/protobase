import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import postgres from 'postgres'
import semver from 'semver'
import { manifestFile, readManifest } from '../bundle/manifest'
import { applyMigrations } from '../migration/apply-migrations'
import { bundleConfigFile } from '../worker/start-worker'
import { configFramework } from '../migration/framework/project-framework'
import { checkBundleManifest } from './bundle-manifest'
import { loadBundle } from './load-bundle'
import { protobaseVersion } from '../version/version'

/**
 * The runtime's `migrate`: applies the migrations the bundle carries to DATABASE_URL with the framework's own steps
 * its protobase.snapshot.json records (see applyMigrations). It loads the bundle's config for the steps' names, and
 * runs no other code of the app. On a failure the error ends the process, which closes the connection.
 */
export const migrateBundle = async (bundle: string, env: Record<string, string | undefined>, out: (text: string) => void) => {
  const file = await bundleConfigFile(bundle)
  checkBundleManifest(file)
  const dir = path.dirname(file)
  const manifest = await readManifest(dir)
  if (!manifest.migrations) {
    out('the bundle has no migrations\n')
    return
  }
  if (!env.DATABASE_URL) throw new Error('No database: set DATABASE_URL')
  const migrations = path.join(dir, manifest.migrations)
  if (!existsSync(migrations)) throw new Error(`The bundle's manifest names ${manifest.migrations}, which the bundle lacks: build it again`)
  // A bundle built on another release records the steps of that release, which this one does not write: its files go
  // alone, and `migrate-release` brings the database to this release's steps. The release is the manifest's `protobase`,
  // the framework the bundle was built with, which its shell's copy, from the building CLI, may differ from.
  const built = (JSON.parse(await readFile(path.join(dir, manifestFile), 'utf8')) as { protobase: string }).protobase
  const sameRelease = built === protobaseVersion
  const framework = sameRelease ? await configFramework(await loadBundle(file, 'tool'), migrations, env.DATABASE_URL) : undefined
  // Its own connection: the pool of db/connect.ts opens read-only sessions.
  const sql = postgres(env.DATABASE_URL, { max: 1, onnotice: () => {} })
  await applyMigrations(sql, migrations, out, framework && { framework })
  await sql.end()
  if (sameRelease) return
  // A newer bundle's steps are its own release's, which only that release's runtime applies.
  const next = semver.gt(built, protobaseVersion) ? `run its \`migrate\` on the Protobase ${built} runtime` : 'run `migrate-release`'
  out(`the bundle was built on Protobase ${built} and this runtime is ${protobaseVersion}: ${next} for the framework's steps\n`)
}

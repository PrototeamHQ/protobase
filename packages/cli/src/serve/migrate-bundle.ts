import { existsSync } from 'node:fs'
import path from 'node:path'
import postgres from 'postgres'
import { readManifest } from '../bundle/manifest'
import { applyMigrations } from '../migration/apply-migrations'
import { bundleConfigFile } from '../worker/start-worker'
import { configFramework } from '../migration/framework/project-framework'
import { checkBundleManifest } from './bundle-manifest'
import { loadBundle } from './load-bundle'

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
  const framework = await configFramework(await loadBundle(file), migrations, env.DATABASE_URL)
  // Its own connection: the pool of db/connect.ts opens read-only sessions.
  const sql = postgres(env.DATABASE_URL, { max: 1, onnotice: () => {} })
  await applyMigrations(sql, migrations, out, { framework })
  await sql.end()
}

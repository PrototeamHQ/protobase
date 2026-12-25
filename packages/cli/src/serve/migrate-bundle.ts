import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import postgres from 'postgres'
import { bundleConfigFile, manifestFile, readManifest } from '../bundle/manifest'
import { applyMigrations, lockKey, lockTaken } from '../migration/apply-migrations'
import { rotateLiveAccess } from '../migration/rotate-live-access'
import { configFramework } from '../migration/framework/project-framework'
import { checkBundleManifest } from './bundle-manifest'
import { loadBundle } from './load-bundle'
import { protobaseVersion } from '../version/version'

// The live tokens' access id (`rotateLiveAccess`) in a transaction of its own, behind the lock `migrate` takes.
const rotateAlone = async (url: string, config: string | undefined, out: (text: string) => void) => {
  const sql = postgres(url, { max: 1, onnotice: () => {} })
  await sql.begin(async (tx) => {
    const [lock] = await tx<{ locked: boolean }[]>`select pg_try_advisory_xact_lock(${lockKey}) as locked`
    if (!lock!.locked) throw new Error(lockTaken)
    await rotateLiveAccess(tx, config, out)
  })
  await sql.end()
}

/**
 * The runtime's `migrate`: applies the migrations the bundle carries to DATABASE_URL with the framework's own steps
 * its protobase.snapshot.json records (see applyMigrations), and gives the live tokens a new access id when the
 * manifest's `access`, the config module's SHA-256, differs from the one the database holds (`rotateLiveAccess`). It
 * checks the bundle's config before changing the database and uses it for the steps' names. A bundle without
 * migrations needs no database, and with DATABASE_URL still gives the live tokens a new access id. On a failure the error ends the
 * process, which closes the connection.
 */
export const migrateBundle = async (bundle: string, env: Record<string, string | undefined>, out: (text: string) => void) => {
  const file = await bundleConfigFile(bundle)
  checkBundleManifest(file)
  const dir = path.dirname(file)
  const manifest = await readManifest(dir)
  if (!manifest.migrations) {
    await loadBundle(file, 'tool')
    out('the bundle has no migrations\n')
    if (env.DATABASE_URL) await rotateAlone(env.DATABASE_URL, manifest.access, out)
    return
  }
  if (!env.DATABASE_URL) throw new Error('No database: set DATABASE_URL')
  const migrations = path.join(dir, manifest.migrations)
  if (!existsSync(migrations)) throw new Error(`The bundle's manifest names ${manifest.migrations}, which the bundle lacks: build it again`)
  // A bundle's snapshot records the steps of the release it was built with, the manifest's `protobase`, which its
  // shell's copy, from the building CLI, may differ from: only that release's runtime applies them.
  const built = (JSON.parse(await readFile(path.join(dir, manifestFile), 'utf8')) as { protobase: string }).protobase
  if (built !== protobaseVersion) throw new Error(`The bundle was built on Protobase ${built} and this runtime is ${protobaseVersion}: run its \`migrate\` on the Protobase ${built} runtime, then \`migrate-release\` on this one`)
  const framework = await configFramework(await loadBundle(file, 'tool'), migrations, env.DATABASE_URL)
  // Its own connection: the pool of db/connect.ts opens read-only sessions.
  const sql = postgres(env.DATABASE_URL, { max: 1, onnotice: () => {} })
  await applyMigrations(sql, migrations, out, { framework, access: { ...(manifest.access && { config: manifest.access }) } })
  await sql.end()
}

import { existsSync } from 'node:fs'
import path from 'node:path'
import postgres from 'postgres'
import { applyMigrations } from './apply-migrations'
import type { Extension } from '../project/extensions'
import { configFramework } from './framework/project-framework'
import { loadMigrationConfig } from './load-project'
import { planMigrations } from './plan-migrations'
import { snapshotFile } from './snapshot/snapshot-file'
import { importState } from '../supabase/import-state'

export const migrationsDir = 'db/migrations'

/**
 * The CLI's `migrate`: applies the project's db/migrations to the database with the framework's own steps its
 * protobase.snapshot.json records, as the runtime's `migrate` applies a bundle's (see applyMigrations). It loads the
 * project's config, as `protobase migration` does, for the steps' names. The connection is asked for only once the
 * config is loaded; a project with neither migrations nor a snapshot needs none. Its config is no bundled module whose
 * code it could compare, so each run gives the live tokens a new access id, ending those given before (`rotateLiveAccess`). With `plan`, it prints what it would apply instead (see planMigrations); with `force`, a sign-in
 * module turned on again brings back the rows its tables kept; `extensions` are merged before the project's config, as
 * `protobase migration --extend` merged them.
 */
export const migrateProject = async (projectDir: string, connectionUrl: () => string, out: (text: string) => void, { plan = false, force = false, extensions = [] as Extension[] } = {}) => {
  const dir = path.join(projectDir, migrationsDir)
  const config = await loadMigrationConfig(projectDir, extensions)
  const { requireFinishedModuleForgets, requireRecordedModuleSteps } = await import('../modules/migrations')
  const { requireRecordedSettings } = await import('../modules/settings')
  await requireFinishedModuleForgets(projectDir, dir)
  await requireRecordedModuleSteps(dir, config.appModules)
  requireRecordedSettings(config.moduleSelections)
  if (!existsSync(dir) && !existsSync(path.join(projectDir, snapshotFile))) {
    out(`the project has no ${migrationsDir} or ${snapshotFile}\n`)
    return
  }
  const url = connectionUrl()
  const framework = await configFramework(config, projectDir, url)
  const snapshot = framework.target.snapshot
  if (snapshot?.decisions.appModules && !snapshot.model.auth && !snapshot.model.modules) {
    // The import applies its SQL first. The snapshot still holds the app modules' settings for this run.
    const state = importState(projectDir)
    if (state.hasData() && state.hasManifest()) framework.target.snapshot = undefined
  }
  // Its own connection: the pool of db/connect.ts opens read-only sessions.
  const sql = postgres(url, { max: 1, onnotice: () => {} })
  try {
    await (plan ? planMigrations(sql, dir, out, framework) : applyMigrations(sql, dir, out, { force, framework, access: {} }))
  } finally {
    await sql.end()
  }
}

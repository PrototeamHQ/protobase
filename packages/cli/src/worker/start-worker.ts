import { statSync } from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { checkMigrationRecord, configExports, hasBuckets, isCaptured, startJobs } from '@protobase/server'
import { buildProject, type AppDatabase } from '../config/build-project'
import { builtRuntimeModel } from '../config/project-modules'
import type { MergedConfig } from '../config/merge-config'
import { projectAdmin } from '../project/project-admin'
import { readManifest } from '../bundle/manifest'
import { openAppDatabase } from '../project/pg-db'
import { checkBundleManifest } from '../serve/bundle-manifest'
import { loadBundle } from '../serve/load-bundle'
import { protobaseVersion } from '../version/version'

// The config module of a bundle from `protobase build`, given its folder or the module itself.
export const bundleConfigFile = async (bundle: string) => {
  if (!statSync(bundle).isDirectory()) return bundle
  return path.join(bundle, (await readManifest(bundle)).server)
}

export type WorkerOptions = {
  /** The bundle's config, read with this process's environment (`loadBundle`). */
  config: MergedConfig
  databaseUrl?: string
  // When the bundle was built (ms): its recurring jobs run on the newest version's schedules (StartJobsOptions.builtAt).
  builtAt?: number
  // How the app's database is opened; tests replace it.
  openDb?: (url: string) => AppDatabase
}

/**
 * Runs the project's jobs, and nothing else, until `stop`: the same handlers `protobase serve` runs, in a process of
 * their own, built from the config the same way. It reads the record of migrations at start and refuses a database
 * the app would not start on, like `serve`.
 */
export const startWorker = async ({ config, databaseUrl, builtAt, openDb = (url) => openAppDatabase(pg, url) }: WorkerOptions) => {
  if (!databaseUrl) throw new Error('No database: set DATABASE_URL')
  const database = openDb(databaseUrl)
  const { db } = database
  const start = async () => {
    const project = await buildProject(config, database)
    // Events and history are captured, mentions in comments mailed, AI fields filled and time rollups refreshed by
    // Protobase's own jobs.
    const builtIn = configExports(project.config).resources.some((resource) => {
      const model = resource.toModel()
      return isCaptured(model) || model.live || model.comments || Object.values(model.fields).some((field) => field.ai) || hasBuckets(model)
    })
    if (project.jobs.length === 0 && !builtIn) throw new Error('The bundle has no jobs: name their module in protobase.config.ts as `jobs`, or give a resource events, history, comments or an AI field, or declare a time rollup')
    const { admin, jobs: definitions } = projectAdmin(project, db)
    await checkMigrationRecord(db, builtRuntimeModel(project), protobaseVersion)
    return { definitions, runtime: await startJobs({ db, scope: await admin.organizationScope(), jobs: definitions, ...(builtAt !== undefined && { builtAt }), decryptField: admin.decryptField, documents: admin.documents, ...(project.mailer && { mailer: project.mailer }), ...(admin.unsubscribe && { unsubscribe: admin.unsubscribe }), onError: (error) => console.error(error) }) }
  }
  const { definitions, runtime: jobs } = await start().catch(async (error: Error) => {
    await db.destroy()
    throw error
  })
  return {
    jobs: definitions.length,
    // Lets running jobs finish, then drains the pool it opened.
    stop: async () => {
      await jobs.stop()
      await db.destroy()
    },
  }
}

/** `protobase worker <bundle>`: the bundle's config and when it was built, from the manifest beside it. */
export const loadWorkerBundle = async (bundle: string) => {
  const file = await bundleConfigFile(bundle)
  checkBundleManifest(file)
  const { builtAt } = await readManifest(path.dirname(file))
  return { config: await loadBundle(file), ...(builtAt !== undefined && { builtAt }) }
}

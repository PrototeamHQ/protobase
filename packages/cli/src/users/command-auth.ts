import pg from 'pg'
import type { AdminAuth } from '@protobase/server'
import { projectAuth, type AppDatabase } from '../config/build-project'
import type { MergedConfig } from '../config/merge-config'
import { projectWorkflows } from '../config/project-parts'
import { openAppDatabase } from '../project/pg-db'

export type LoadUserCommandConfig = () => Promise<MergedConfig>

/** Run a user command over sign-in from its source or bundle config, then close the database. */
export const withUserCommandAuth = async <T>(loadConfig: LoadUserCommandConfig, run: (auth: AdminAuth, database: AppDatabase) => Promise<T>): Promise<T> => {
  const config = await loadConfig()
  if (!config.auth) throw new Error('Sign-in is off (`auth: false` in the config), so the app has no users to manage')
  if (!process.env.DATABASE_URL) throw new Error('No database: set DATABASE_URL')
  const database = openAppDatabase(pg, process.env.DATABASE_URL)
  try {
    const workflows = await projectWorkflows(config)
    return await run((await projectAuth(config, database, workflows))!, database)
  } finally {
    await database.db.destroy()
  }
}

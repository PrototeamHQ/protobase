import pg from 'pg'
import type { AdminAuth } from '@protobase/server'
import { releaseConnectionsWithUsers, removeDevicesWithUsers, removeHistoryWithUsers } from '@protobase/server/internal'
import { projectAuth } from '../config/build-project'
import { configModules } from '../config/project-modules'
import { projectNotifications, projectWorkflows } from '../config/project-parts'
import { loadSourceConfig } from '../config/source-config'
import { withDevUrl } from '../config/tool-url'
import { loadNearestEnvFile } from '../dev/env'
import { openAppDatabase } from '../project/pg-db'

export const loadToolConfig = async (projectDir: string) => {
  loadNearestEnvFile(projectDir)
  return withDevUrl(await loadSourceConfig(projectDir, { command: 'tool' }), projectDir)
}

/** The schema modules the config of the project in `projectDir` needs (`configModules`). */
export const loadProjectModules = async (projectDir: string) => configModules(await loadToolConfig(projectDir))

/**
 * The sign-in of the project in `projectDir`, built from its config's `auth` over DATABASE_URL, with only the plugins
 * it turns on, at the project's dev address when it sets no `url` (`withDevUrl`); `undefined` when sign-in is off.
 * With a device or history store of the app's own (notifications/store.ts, notifications/history-store.ts), deleting a
 * user removes their devices or history from it too; the built-in tables go with the user by their foreign keys. With
 * workflows, deleting a user revokes their connected accounts and parks the triggers on them, as the app does,
 * reporting a token it left valid on stderr.
 */
export const loadSignIn = async (projectDir: string): Promise<AdminAuth | undefined> => {
  const config = await loadToolConfig(projectDir)
  if (!config.auth) return
  if (!process.env.DATABASE_URL) throw new Error('No database: set DATABASE_URL')
  const database = openAppDatabase(pg, process.env.DATABASE_URL)
  const [workflows, notifications] = await Promise.all([projectWorkflows(config), projectNotifications(config)])
  const auth = await projectAuth(config, database, workflows)
  if (workflows) releaseConnectionsWithUsers(auth!, workflows, { db: database.db, report: (error) => void process.stderr.write(`${error.message}\n`) })
  if (notifications?.store) removeDevicesWithUsers(auth!, notifications.store)
  if (notifications?.historyStore) removeHistoryWithUsers(auth!, notifications.historyStore)
  return auth!
}

/** The project's sign-in (`loadSignIn`), refused when it is off, for the commands that manage its users. */
export const loadProjectAuth = async (projectDir: string): Promise<AdminAuth> => {
  const auth = await loadSignIn(projectDir)
  if (!auth) throw new Error('Sign-in is off (`auth: false` in the config), so the app has no users to manage')
  return auth
}

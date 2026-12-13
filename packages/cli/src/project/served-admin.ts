import type { UpgradeWebSocket } from 'hono/ws'
import type { Db } from '@protobase/query'
import { readDefinitionsVersion, readLiveAccess, reloadingAdmin, type ErrorReporter, type ReplicaWatch } from '@protobase/server'
import type { BuiltProject } from '../config/build-project'
import { builtModules } from '../config/project-modules'
import type { BundleUi } from '../serve/bundle-ui'
import { projectAdmin } from './project-admin'
import { readUserTables } from './project-user-tables'

/**
 * The admin a serving process answers with (`projectAdmin`), with the live tokens' access id the database holds, read
 * once as it starts (`readLiveAccess`) for an app the relay serves or can move to, which needs its table, when it was
 * recorded for the config module of the bundle `ui` names. With `userTables`, it is rebuilt when the tables users add change
 * (`reloadingAdmin`); the version is read before the tables, so a change between the two reads rebuilds again.
 */
export const servedAdmin = async (project: BuiltProject, db: Db, ui?: BundleUi, reporter?: ErrorReporter, upgradeWebSocket?: UpgradeWebSocket, replica?: ReplicaWatch) => {
  const access = builtModules(project).live_access ? await readLiveAccess(db, ui?.access) : undefined
  if (!project.userTables) return projectAdmin(project, db, ui, reporter, upgradeWebSocket, undefined, replica, access)
  const version = await readDefinitionsVersion(db)
  const tables = await readUserTables(db)
  const built = projectAdmin(project, db, ui, reporter, upgradeWebSocket, tables, replica, access)
  const admin = reloadingAdmin({
    first: built.admin,
    version,
    readVersion: () => readDefinitionsVersion(db),
    readTables: () => readUserTables(db),
    build: (changed) => projectAdmin(project, db, ui, reporter, upgradeWebSocket, changed, replica, access).admin,
    report: built.report,
    ...(project.options?.statementTimeoutMs !== undefined && { statementTimeoutMs: project.options.statementTimeoutMs }),
  })
  return { ...built, admin }
}

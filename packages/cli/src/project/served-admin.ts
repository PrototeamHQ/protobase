import type { UpgradeWebSocket } from 'hono/ws'
import type { Db } from '@protobase/query'
import type { ErrorReporter, ReplicaWatch } from '@protobase/server'
import { reloadingAdmin } from '@protobase/server/internal'
import { blockingForeignKeys, readDefinitionsVersion, readLiveAccess } from '@protobase/server/internal/migrations'
import { configExports } from '@protobase/server/internal/project'
import type { BuiltProject } from '../config/build-project'
import { builtModules } from '../config/project-modules'
import type { BundleUi } from '../serve/bundle-ui'
import { projectAdmin } from './project-admin'
import { readUserTables } from './project-user-tables'

// The foreign keys, read once: a start that cannot read them stops with why, rather than serving deletes without them
const startupForeignKeys = (db: Db) =>
  blockingForeignKeys(db).catch((error: unknown) => {
    throw new Error(`Could not read the database's foreign keys, which say what keeps records from being deleted: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  })

/**
 * The admin a serving process answers with (`projectAdmin`), with the live tokens' access id the database holds, read
 * once as it starts (`readLiveAccess`) for an app the relay serves or can move to, which needs its table, when it was
 * recorded for the config module of the bundle `ui` names, and the database's foreign keys that refuse a delete, which
 * `/meta` then trims per caller and never reads again, for an app with resources: a read that fails stops the start.
 * With `userTables`, it is rebuilt when the tables users add change (`reloadingAdmin`); the version is read before the tables, so a change between the two reads rebuilds again.
 */
export const servedAdmin = async (project: BuiltProject, db: Db, ui?: BundleUi, reporter?: ErrorReporter, upgradeWebSocket?: UpgradeWebSocket, replica?: ReplicaWatch) => {
  const access = builtModules(project).live_access ? await readLiveAccess(db, ui?.access) : undefined
  const foreignKeys = configExports(project.config).resources.length > 0 || project.userTables ? await startupForeignKeys(db) : undefined
  if (!project.userTables) {
    const built = await projectAdmin(project, db, ui, reporter, upgradeWebSocket, undefined, replica, access, foreignKeys)
    await built.admin.verifyPeople?.()
    return built
  }
  const version = await readDefinitionsVersion(db)
  const tables = await readUserTables(db)
  const built = await projectAdmin(project, db, ui, reporter, upgradeWebSocket, tables, replica, access, foreignKeys)
  await built.admin.verifyPeople?.()
  const admin = reloadingAdmin({
    first: built.admin,
    version,
    readVersion: () => readDefinitionsVersion(db),
    readTables: () => readUserTables(db),
    build: async (changed) => (await projectAdmin(project, db, ui, reporter, upgradeWebSocket, changed, replica, access, foreignKeys)).admin,
    report: built.report,
    ...(project.options?.statementTimeoutMs !== undefined && { statementTimeoutMs: project.options.statementTimeoutMs }),
  })
  return { ...built, admin }
}

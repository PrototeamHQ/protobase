import type { UpgradeWebSocket } from 'hono/ws'
import type { Db } from '@protobase/query'
import { createAdmin, type ErrorReporter, type ForeignKey, type ReplicaWatch, type UserTables } from '@protobase/server'
import { configExports } from '@protobase/server/internal/project'
import type { BuiltProject } from '../config/build-project'
import type { BundleUi } from '../serve/bundle-ui'

/**
 * The admin API of a built project over `db`, as `dev`, `serve` and `worker` run it: its config module's resources,
 * views, pages, subscriptions and form templates, and the rest of its config; served from a bundle, the plugins it carries, their field
 * types and which icons are the project's own (`protobase dev` passes the project's icons alone). `jobs` are the
 * project's own and the delivery of its events and history. With a `reporter`, every error the API turns into a 500,
 * and every stopped query, goes to the error tracker too, besides the project's `onUnhandledError` or the console. With
 * the host's `upgradeWebSocket`, it serves the record channels too. With `userTables`, the tables users add serve
 * beside the config's resources (see `readUserTables`). With `replica`, `/meta` names the replication of a read replica
 * (see `watchReplica`). With `liveAccess`, the access id the database holds, reads give live tokens over the relay (see
 * `readLiveAccess`). With `foreignKeys`, read as it starts, `/meta` names what can keep records from being deleted (see
 * `blockingForeignKeys`). `report` is what the admin does with an unhandled error.
 */
export const projectAdmin = async (project: BuiltProject, db: Db, ui?: BundleUi, reporter?: ErrorReporter, upgradeWebSocket?: UpgradeWebSocket, userTables?: UserTables, replica?: ReplicaWatch, liveAccess?: string, foreignKeys?: ForeignKey[]) => {
  const { resources, views, pages, dialogs, documents, translations, templates, userMenu, bottomBars, shell, subscriptions, formTemplates, formSources } = configExports(project.config)
  const unhandled = project.options?.onUnhandledError ?? ((error: unknown) => console.error(error))
  const report = (error: unknown, request?: Request) => {
    reporter?.report(error, request)
    unhandled(error, request)
  }
  const admin = await createAdmin({
    resources,
    views,
    ...(userTables && { userTables }),
    pages,
    dialogs,
    ...(translations && { translations }),
    templates,
    documents,
    ...(project.documentRenderers && { documentRenderers: project.documentRenderers }),
    ...(userMenu && { userMenu }),
    bottomBars,
    ...(shell && { shell }),
    db,
    authenticate: project.authenticate,
    ...(project.secret && { secret: project.secret }),
    ...(project.auth && { auth: project.auth }),
    ...(project.functions && { functions: project.functions }),
    ...(project.files && { files: project.files }),
    ...(project.root !== undefined && { root: project.root }),
    ...(project.events && { events: project.events }),
    ...(project.history && { history: project.history }),
    ...(project.webhooks && { webhooks: project.webhooks }),
    ...(project.workflows && { workflows: project.workflows }),
    ...(project.realtime && { realtime: project.realtime }),
    ...(project.notifications && { notifications: project.notifications }),
    ...(project.status && { status: project.status }),
    ...(project.unsubscribe && { unsubscribe: project.unsubscribe }),
    ...(project.mailFeedback && { mailFeedback: true }),
    ...(project.calls && { calls: project.calls }),
    ...(project.mobile && { mobile: project.mobile }),
    ...(project.app && { app: project.app }),
    ...(ui?.icons && { icons: ui.icons }),
    jobs: project.jobs,
    ...(project.derived && { derived: project.derived }),
    subscriptions,
    formTemplates,
    formSources,
    ...(ui?.frames && { frames: ui.frames }),
    ...(project.serverPlugins && { serverPlugins: project.serverPlugins }),
    ...(upgradeWebSocket && { upgradeWebSocket }),
    ...(foreignKeys && { foreignKeys }),
    ...(replica && { replica }),
    ...(liveAccess !== undefined && { liveAccess }),
    options: {
      ...project.options,
      onUnhandledError: report,
    },
  })
  return { admin, jobs: [...project.jobs, ...admin.jobs], report }
}

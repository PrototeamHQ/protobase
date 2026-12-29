import { Hono } from 'hono'
import { createErrorHandler } from '../error-handler'
import type { Admin, AdminEnv } from '../types'
import { fieldsResourceName, tablesResourceName } from './definitions-resources'
import { latestAdmin } from './latest-admin'
import type { UserTables } from './user-table-resources'

export type ReloadingAdminInput = {
  /** The admin startup built, from the user tables of `version`. */
  first: Admin
  version: string
  /** The definitions version now (`readDefinitionsVersion`). */
  readVersion: () => Promise<string>
  /** The user tables now (`userTableResources`). */
  readTables: () => Promise<UserTables>
  /** The admin of the app with these user tables, as startup built `first`. */
  build: (tables: UserTables) => Admin | Promise<Admin>
  /** The app's `onUnhandledError`: a failed version read, and an admin that does not build. */
  report?: (error: unknown, request?: Request) => void
  statementTimeoutMs?: number
  now?: () => number
}

// The API's answer to a resource or field it does not know is a problem, not found or invalid.
const problemStatuses = new Set([400, 404])
const namesUnknown = (response: Response) => problemStatuses.has(response.status) && (response.headers.get('content-type')?.startsWith('application/problem+json') ?? false)

// A request that a second admin can answer again: one without a body as it is, one with JSON read once; another body
// is a stream, answered once. The copy names its method and headers, as Node's adapter hands over a request of its own
// class, which the platform's Request reads as a bare URL, a GET.
const replayable = async (request: Request) => {
  if (!request.body) return () => request
  if (!request.headers.get('content-type')?.includes('json')) return
  const body = await request.arrayBuffer()
  return () => new Request(request.url, { method: request.method, headers: request.headers, body, signal: request.signal })
}

// A write that may have changed a definition: to one of their resources, or a batch, which may hold one.
const writesDefinitions = (request: Request, path: string) =>
  request.method !== 'GET' && request.method !== 'HEAD' && (path.endsWith(':batchWrite') || path.split('/').some((segment) => segment === tablesResourceName || segment === fieldsResourceName))

/**
 * The app's admin, rebuilt when the tables users add change, so every process serves a new definition without a
 * restart. `/meta` reads the definitions version first; any other request at most once a second, and once more when the
 * admin answers it not found or invalid, as it does a resource or field it does not know, and then is answered again by
 * the admin built anew. A request finishes on the admin it started with, and a WebSocket keeps the admin it opened
 * with. An admin that does not build with the new definitions is reported, and the one before keeps serving.
 * A write to a definition that succeeded rebuilds it at once, before it is answered, so the next request of the writer
 * finds the change. `reload()` reads the version at once, for the process that changed a definition another way. The
 * jobs, the realtime prune and the field decrypter are those of `first`; `stopHolding` answers the requests every admin
 * it built holds open.
 */
export const reloadingAdmin = ({ first, version, readVersion, readTables, build, report, statementTimeoutMs, now }: ReloadingAdminInput) => {
  // Every admin built that something still holds, such as a request held open on it, which `stopHolding` answers.
  const built = new Set([new WeakRef(first)])
  const keep = (admin: Admin) => {
    for (const ref of built) if (!ref.deref()) built.delete(ref)
    built.add(new WeakRef(admin))
    return admin
  }
  const rebuild = async (current: Admin) => {
    const tables = await readTables()
    // Any error of the build: the checks of createAdmin throw plain errors, each naming what it refused.
    try {
      return keep(await build(tables))
    } catch (error) {
      report?.(new Error('The tables users add changed, but the app does not build with them, so it serves the tables it served before', { cause: error }))
      return current
    }
  }
  const latest = latestAdmin({ admin: first, version, readVersion, rebuild, ...(now && { now }) })

  const answerOn = async (request: Request, env: Parameters<Admin['fetch']>[1], path: string) => {
    const atOnce = path === first.metaPath || path.startsWith(`${first.metaPath}/`)
    const admin = await latest.get(atOnce)
    const again = atOnce ? undefined : await replayable(request)
    if (!again) return admin.fetch(request, env)
    const answered = await admin.fetch(again(), env)
    if (!namesUnknown(answered)) return answered
    const fresh = await latest.get(true)
    return fresh === admin ? answered : fresh.fetch(again(), env)
  }

  const answer = async (request: Request, env: Parameters<Admin['fetch']>[1]) => {
    const path = new URL(request.url).pathname
    const answered = await answerOn(request, env, path)
    if (answered.ok && writesDefinitions(request, path)) await latest.get(true)
    return answered
  }

  const app = new Hono<AdminEnv>()
  app.onError(createErrorHandler(report, statementTimeoutMs))
  app.all('*', (c) => answer(c.req.raw, c.env))
  const reload = async () => void (await latest.get(true))
  const stopHolding = async () => void (await Promise.all([...built].map((ref) => ref.deref()?.stopHolding())))
  return Object.assign(app, { jobs: first.jobs, startRealtimePrune: first.startRealtimePrune, stopHolding, decryptField: first.decryptField, documents: first.documents, metaPath: first.metaPath, organizationScope: first.organizationScope, ...(first.unsubscribe && { unsubscribe: first.unsubscribe }), reload })
}

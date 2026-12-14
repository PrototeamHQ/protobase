import { Scalar } from '@scalar/hono-api-reference'
import { Hono } from 'hono'
import type { Deps } from '../deps'
import type { ApiFunction } from '../functions/define-function'
import { apiTitle, openApiDocument } from '../openapi/document'
import { functionPaths } from '../openapi/function-paths'
import { nestedListPaths } from '../openapi/nested-list-paths'
import { requestAccess } from '../request-access'
import type { AdminEnv } from '../types'

/**
 * The OpenAPI document and the Scalar reference, both titled with the app's name. Both need a token: the document lists
 * what the caller may see and do, the functions they may call included.
 */
export const docsRoutes = (deps: Deps, appName: string, functions: Record<string, ApiFunction> = {}) => {
  const app = new Hono<AdminEnv>()
  app.get('/openapi.json', async (c) => {
    const accesses = await Promise.all(deps.registry.entries.map((entry) => requestAccess(deps, entry, c.get('session'))))
    const visible = accesses.filter((access) => Object.values(access.resolved.operations).some(Boolean))
    const callable = Object.fromEntries(Object.entries(functions).filter(([name]) => deps.functionGates?.[name]?.(c.get('session'))))
    return c.json(openApiDocument(visible, deps.basePath, appName, await nestedListPaths(visible), functionPaths(callable)))
  })
  // Relative to `/docs`, like the document's servers, so the reference works on every host and prefix.
  app.get('/docs', Scalar({ url: 'openapi.json', pageTitle: apiTitle(appName) }))
  return app
}

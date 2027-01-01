import * as nodeServer from '@hono/node-server'
import * as apiReference from '@scalar/hono-api-reference'
import * as aipParsers from 'aip-parsers'
import * as betterAuth from 'better-auth'
import * as hono from 'hono'
import * as honoCors from 'hono/cors'
import * as honoHttpException from 'hono/http-exception'
import * as honoValidator from 'hono/validator'
import * as jose from 'jose'
import * as kysely from 'kysely'
import * as kyselyPostgres from 'kysely/helpers/postgres'
import * as pg from 'pg'
import * as postgres from 'postgres'
import * as react from 'react'
import * as reactJsxRuntime from 'react/jsx-runtime'
import * as zod from 'zod'
import * as protobaseConfig from '@protobase/config'
import * as layout from '@protobase/layout'
import * as query from '@protobase/query'
import * as schema from '@protobase/schema'
import * as schemaInternal from '@protobase/schema/internal'
import * as server from '@protobase/server'
import * as workflowPlugin from '@protobase/workflows/plugin'
import hostLibraries from './host-libraries/index.cjs'
import type { HostModuleId, InstalledHostModuleId, LazyHostModuleId } from './host-module-ids'

const hostModules: Record<Exclude<HostModuleId, LazyHostModuleId | InstalledHostModuleId | keyof typeof hostLibraries>, Record<string, unknown>> = {
  '@protobase/config': protobaseConfig,
  '@protobase/schema': schema,
  '@protobase/schema/internal': schemaInternal,
  '@protobase/layout': layout,
  '@protobase/layout/jsx-runtime': layout.jsxRuntime,
  '@protobase/query': query,
  '@protobase/server': server,
  '@protobase/workflows/plugin': workflowPlugin,
  kysely,
  'kysely/helpers/postgres': kyselyPostgres,
  pg,
  postgres,
  'better-auth': betterAuth,
  hono,
  'hono/cors': honoCors,
  'hono/http-exception': honoHttpException,
  'hono/validator': honoValidator,
  jose,
  zod,
  'aip-parsers': aipParsers,
  '@hono/node-server': nodeServer,
  '@scalar/hono-api-reference': apiReference,
  react,
  'react/jsx-runtime': reactJsxRuntime,
}

// Loaded when a bundle imports them or the server first needs them: the email layout alone, which brings React Email's
// components, takes a fifth of a second. A dynamic import, so the runtime's single-file bundle carries each too. It goes
// through the CLI's own alias for the module (the `imports` of its package.json): under Bun its own id is the virtual
// module below, which would load itself again.
const lazyHostModules: Record<LazyHostModuleId, () => Promise<Record<string, unknown>>> = {
  '@protobase/server/function-app': () => import('#server-function-app'),
  '@protobase/server/tcp-bridge': () => import('#server-tcp-bridge'),
  '@protobase/server/template': () => import('#server-template'),
  '@protobase/server/notifications': () => import('#server-notifications'),
  '@protobase/server/tools': () => import('#server-tools'),
  '@protobase/server/storage': () => import('#server-storage'),
  '@protobase/server/email': () => import('#server-email'),
}

type ModuleLoader = () => { exports: Record<string, unknown>; loader: 'object' } | Promise<{ exports: Record<string, unknown>; loader: 'object' }>
type BunRuntime = { plugin(plugin: { name: string; setup(build: { module(id: string, load: ModuleLoader): void }): void }): void }

// Under Bun, a bundle's imports of the host modules resolve to the runtime's own copies, with no node_modules
// anywhere (Bun's virtual modules), in the runtime image and in `protobase serve` alike. Under Node they resolve from the
// project's node_modules.
export const provideHostModules = () => {
  const bun = (globalThis as { Bun?: BunRuntime }).Bun
  if (!bun) return
  bun.plugin({
    name: 'protobase-host-modules',
    setup: (build) => {
      for (const [id, exports] of Object.entries(hostModules)) build.module(id, () => ({ exports, loader: 'object' }))
      for (const [id, load] of Object.entries(hostLibraries)) build.module(id, () => ({ exports: load(), loader: 'object' }))
      for (const [id, load] of Object.entries(lazyHostModules)) build.module(id, async () => ({ exports: await load(), loader: 'object' }))
    },
  })
}

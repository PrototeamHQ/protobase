// Modules the serve runtime hands to a config bundle, so the bundle and the runtime share one copy of each:
// `protobase build` leaves them as imports and the runtime supplies them (see host-modules.ts). Besides the server
// entry points of the @protobase packages, among them the workflow plugin interface, the main entry of every dependency they run on the server, kysely's
// Postgres helpers, the Hono middleware an API function is likeliest to use, and React with React Email's
// renderer, which `defineEmail` renders an email's component with: one copy for the component and the renderer. Of them, the lazy ones load when a bundle first imports them, not when the runtime starts.
// `@protobase/schema/internal` is for a @protobase package loaded from disk, such as @protobase/documents: the bundle
// carries no copy of a package the runtime supplies, so each entry point such a package imports has to be here.
const lazyServerEntries = ['@protobase/server/email', '@protobase/server/function-app', '@protobase/server/tcp-bridge', '@protobase/server/template', '@protobase/server/notifications', '@protobase/server/tools', '@protobase/server/storage'] as const

export const lazyHostModuleIds = [...lazyServerEntries, '@modelcontextprotocol/server', '@react-email/render'] as const

export const hostModuleIds = [
  '@protobase/config',
  '@protobase/schema',
  '@protobase/schema/internal',
  '@protobase/layout',
  '@protobase/layout/jsx-runtime',
  '@protobase/query',
  '@protobase/server',
  '@protobase/workflows/plugin',
  ...lazyServerEntries,
  'kysely',
  'kysely/helpers/postgres',
  'pg',
  'postgres',
  'better-auth',
  'hono',
  'hono/cors',
  'hono/http-exception',
  'hono/validator',
  'jose',
  'zod',
  'aip-parsers',
  '@hono/node-server',
  '@modelcontextprotocol/server',
  '@scalar/hono-api-reference',
  'react',
  'react/jsx-runtime',
  '@react-email/render',
] as const

export type HostModuleId = (typeof hostModuleIds)[number]

export type LazyHostModuleId = (typeof lazyHostModuleIds)[number]

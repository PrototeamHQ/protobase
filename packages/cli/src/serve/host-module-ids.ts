// Modules a config bundle gets where it is served, so the bundle and the runtime share one copy of each:
// `protobase build` leaves them as imports and the runtime supplies them (see host-modules.ts), but for the installed
// ones below. An app built with the CLI or an image lists none of their packages (`protobase types --setup`). Besides the server
// entry points of the @protobase packages, among them the workflow plugin interface, the main entry of every dependency they run on the server, kysely's
// Postgres helpers, the Hono middleware an API function is likeliest to use, and React with React Email's
// renderer, which `defineEmail` renders an email's component with, and its components: one copy for the component and the renderer. Of them, the lazy ones load when a bundle first imports them, not when the runtime starts.
// `@protobase/schema/internal` is for a @protobase package loaded from disk, such as @protobase/documents: the bundle
// carries no copy of a package the runtime supplies, so each entry point such a package imports has to be here.
const lazyServerEntries = ['@protobase/server/email', '@protobase/server/function-app', '@protobase/server/tcp-bridge', '@protobase/server/template', '@protobase/server/notifications', '@protobase/server/tools', '@protobase/server/storage'] as const

export const lazyHostModuleIds = [...lazyServerEntries, '@modelcontextprotocol/server', '@react-email/render', 'react-email'] as const

// Native packages, which the runtime's one file cannot hold: they stay imports too, and load from where the bundle is
// served. Both images install them in /node_modules, where every folder's lookup ends.
export const installedHostModuleIds = ['sharp'] as const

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
  'react-email',
  ...installedHostModuleIds,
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

export type InstalledHostModuleId = (typeof installedHostModuleIds)[number]

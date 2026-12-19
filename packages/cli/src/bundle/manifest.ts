import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { oauthWellKnownPaths, pngIcons, type AppIcons } from '@protobase/server'
import type { BundleChanges } from '../build/bundle-changes'
import type { relayAppPart } from '../relay/app-entry'

// The deploy bundle's table of contents, read by `protobase serve <dir>` and by any host that serves a bundle.
export const manifestFile = 'protobase.bundle.json'

/**
 * A plugin the bundle carries under `public`: the project's own UI (`app`) or an `--extend` folder's. `path` is its
 * plugin.json inside `public`; `api` is the plugin API it is built for, `protobase` the Protobase versions its author
 * names, if any, and `fields` the field types it provides with the storage types each shows.
 */
export type BundlePlugin = { name: string; path: string; api: number; protobase?: string; fields?: Record<string, string[]> }

/**
 * The prebuilt app the bundle's `public` holds a copy of: the Protobase version and plugin API it is, and the paths
 * that are its files, and when it was built (ms; a shell built before it names none). A host that has a shell of its
 * own serves those paths from it instead, when every plugin of the bundle loads in it.
 */
export type BundleShell = { protobase: string; pluginApi: number; paths: string[]; builtAt?: number }

// `appId` is the app id the binaries are built with, which a signed release's statement binds; a bundle built before it
// names none, and a host that takes it from here offers such a bundle no signed release. `push` is whether the app has
// `notifications()`, with which its binaries compile native push in; a bundle built before it names none, as no binary
// had push then.
export type BundleMobile = { appId?: string; plugins: Record<string, string>; push?: boolean }

// The app's part of its entry in the realtime relay's apps file, as `relayAppPart` makes it: its client events by channel
// resource and, with presence, the path of its presence endpoint and the reports' grace, without any address or key.
export type BundleRealtime = ReturnType<typeof relayAppPart>

export type BundleManifest = {
  // The format of this file.
  version: 3
  // The Protobase version of the copies the bundle was built with, the building CLI's in a bundled project and the
  // installed ones in a locked project: the runtime a host serves the bundle on.
  protobase: string
  // When `protobase build` built it (ms), its mobile release's order. A bundle built before it names none.
  builtAt?: number
  // The config module for the serve runtime, relative to the bundle.
  server: string
  // The app and its plugins, relative to the bundle.
  public: string
  // Paths the server answers: a path is under a prefix when it equals it or continues it with `/`.
  api: string[]
  // The page, inside `public`, that a navigation to any other path that is no file gets.
  spa: string
  // The plugins the app loads first, in this order.
  plugins: BundlePlugin[]
  // The project's theme inside `public`, which the app links after its own stylesheets; empty without one.
  theme: string
  shell: BundleShell
  // The icons inside `public` that are the project's own rather than Protobase's, which the server's web manifest and
  // `/meta` name. A bundle built before it names none.
  icons?: AppIcons
  // The native packages, name → version, that the bundle's copy of the shell runs on in the mobile app (those
  // @protobase/mobile pins). A bundle built before it names none.
  native?: Record<string, string>
  // With the project's `mobile` section, and only then: its plugins, name → the spec it gives, empty when it gives none,
  // whether it has native push, and its app id.
  mobile?: BundleMobile
  // The packages the config module loads from disk, native add-ons and what they need: a node_modules folder beside
  // `server`, relative to the bundle. Only in a bundle that has some.
  nodeModules?: string
  // The project's db/migrations/*.sql, which the serve runtime's `migrate` applies, relative to the bundle. Only in a
  // bundle that has some.
  migrations?: string
  // With `realtime.relay`, and only then, the app's part of its entry in the relay's apps file, which a host that runs
  // the relay completes with the app's address, id and keys.
  realtime?: BundleRealtime
  // The change model a reader of the database's WAL maps rows by (`bundleChanges`): each resource's table, key, tenant
  // and personal columns. A bundle built before it names none.
  changes?: BundleChanges
  // The SHA-256 of the config module (`server`), which holds every access rule: the runtime's `migrate` revokes the live
  // tokens given under the config before when the database holds another (`rotateLiveAccess`). A bundle built before it
  // names none.
  access?: string
  // The frame elements the config draws, by name: each one's page inside `public`, named by its hash, and its SHA-256,
  // which `/meta` names and the app checks a page by before it draws it. Only in a bundle that has some.
  frames?: Record<string, BundleFrame>
}

export type BundleFrame = { file: string; sha256: string }

const isFrames = (value: unknown): value is Record<string, BundleFrame> =>
  isObject(value) && Object.values(value).every((frame) => isObject(frame) && typeof frame.file === 'string' && typeof frame.sha256 === 'string' && /^[0-9a-f]{64}$/.test(frame.sha256))

export const isApiPath = (api: readonly string[], pathname: string) =>
  api.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))

// A bundle's API is createAdmin at its default basePath: resources under /api/v1, /meta and the docs beside them,
// Better Auth under /api/auth. The UI calls those paths and the serve runtime refuses another basePath.
export const bundleBasePath = '/api/v1'

// Where `protobase build` puts each part, and the paths that go to the server: the API, and the documents MCP clients
// discover its sign-in by, which answer 404 without MCP rather than the SPA's page.
export const bundleLayout = { server: 'protobase.config.js', public: 'public', spa: 'index.html', api: ['/api', ...oauthWellKnownPaths], theme: 'protobase.theme.css' } as const

// Where `protobase build` puts the packages the config module loads from disk, when there are any.
export const bundleNodeModules = 'node_modules'

// Where `protobase build` puts the project's migrations, when there are any.
export const bundleMigrations = 'migrations'

const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string')

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const isFieldTypes = (value: unknown): value is Record<string, string[]> => isObject(value) && Object.values(value).every(isStringList)

const isPlugin = (value: unknown): value is BundlePlugin =>
  isObject(value) &&
  typeof value.name === 'string' &&
  typeof value.path === 'string' &&
  Number.isInteger(value.api) &&
  (value.protobase === undefined || typeof value.protobase === 'string') &&
  (value.fields === undefined || isFieldTypes(value.fields))

const isShell = (value: unknown): value is BundleShell =>
  isObject(value) && typeof value.protobase === 'string' && Number.isInteger(value.pluginApi) && isStringList(value.paths) && (value.builtAt === undefined || isTime(value.builtAt))

const isTime = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0

const isVersions = (value: unknown): value is Record<string, string> => isObject(value) && Object.values(value).every((item) => typeof item === 'string')

const isRealtime = (value: unknown): value is BundleRealtime =>
  isObject(value) &&
  (value.client_events === undefined || (isObject(value.client_events) && isObject(value.client_events.channels))) &&
  (value.open_channels === undefined || (isObject(value.open_channels) && isStringList(value.open_channels.prefixes) && Number.isInteger(value.open_channels.bytes_per_second))) &&
  (value.presence === undefined || (isObject(value.presence) && typeof value.presence.path === 'string' && Number.isInteger(value.presence.grace_seconds)))

const isChangeResource = (value: unknown) =>
  isObject(value) &&
  isObject(value.table) &&
  (value.table.schema === null || typeof value.table.schema === 'string') &&
  typeof value.table.name === 'string' &&
  isStringList(value.key) &&
  (value.tenant === null || typeof value.tenant === 'string') &&
  isStringList(value.personal)

const isChanges = (value: unknown): value is BundleChanges => isObject(value) && isObject(value.resources) && Object.values(value.resources).every(isChangeResource)

const isIcons = (value: unknown): value is AppIcons =>
  isObject(value) && typeof value.favicon === 'boolean' && isStringList(value.png) && value.png.every((icon) => icon in pngIcons)

// The bundle's layout; its Protobase version is the host's, to pick the runtime it serves the bundle on.
export type BundleLayout = Omit<BundleManifest, 'protobase'>

export const parseManifest = (value: unknown, file: string): BundleLayout => {
  const manifest = value as Partial<BundleManifest> | null
  if (manifest?.version !== 3) throw new Error(`${file} is not a version 3 bundle manifest; rebuild it with \`protobase build\``)
  const { builtAt, server, public: publicDir, api, spa, plugins, theme, shell, icons, native, mobile, nodeModules, migrations, realtime, changes, access, frames } = manifest
  if (typeof server !== 'string' || typeof publicDir !== 'string' || typeof spa !== 'string' || typeof theme !== 'string' || !isStringList(api)) {
    throw new Error(`${file} needs server, public, spa and theme paths and an api list`)
  }
  if (!Array.isArray(plugins) || !plugins.every(isPlugin)) throw new Error(`${file} needs a plugins list, each with a name, path and api`)
  if (!isShell(shell)) throw new Error(`${file} needs a shell with its protobase version, pluginApi and paths`)
  if (builtAt !== undefined && !isTime(builtAt)) throw new Error(`${file} has a builtAt that is no time in ms`)
  if (icons !== undefined && !isIcons(icons)) throw new Error(`${file} has icons that are not a favicon flag and a list of PNG icons`)
  if (native !== undefined && !isVersions(native)) throw new Error(`${file} has a native that is not a map of package names to versions`)
  if (mobile !== undefined && !(isObject(mobile) && isVersions(mobile.plugins) && (mobile.appId === undefined || typeof mobile.appId === 'string') && (mobile.push === undefined || typeof mobile.push === 'boolean'))) {
    throw new Error(`${file} has a mobile that is not { appId, plugins, push } with an app id, a map of package names to versions and true or false`)
  }
  if (nodeModules !== undefined && typeof nodeModules !== 'string') throw new Error(`${file} has a nodeModules that is no path`)
  if (migrations !== undefined && typeof migrations !== 'string') throw new Error(`${file} has a migrations that is no path`)
  if (realtime !== undefined && !isRealtime(realtime)) throw new Error(`${file} has a realtime that is not { client_events, open_channels, presence } with its channels, open prefixes and budget, and a presence path and grace`)
  if (changes !== undefined && !isChanges(changes)) throw new Error(`${file} has a changes that is not { resources } with each resource's table, key, tenant and personal columns`)
  if (access !== undefined && (typeof access !== 'string' || !/^[0-9a-f]{64}$/.test(access))) throw new Error(`${file} has an access that is no SHA-256 in hex`)
  if (frames !== undefined && !isFrames(frames)) throw new Error(`${file} has frames that are not each { file, sha256 } with a path and a SHA-256 in hex`)
  return {
    version: 3,
    ...(builtAt !== undefined && { builtAt }),
    server,
    public: publicDir,
    api,
    spa,
    plugins,
    theme,
    shell,
    ...(icons && { icons }),
    ...(native && { native }),
    ...(mobile && { mobile }),
    ...(nodeModules === undefined ? {} : { nodeModules }),
    ...(migrations === undefined ? {} : { migrations }),
    ...(realtime && { realtime }),
    ...(changes && { changes }),
    ...(access !== undefined && { access }),
    ...(frames && { frames }),
  }
}

export const readManifest = async (bundleDir: string) => {
  const file = path.join(bundleDir, manifestFile)
  return parseManifest(JSON.parse(await readFile(file, 'utf8')), file)
}

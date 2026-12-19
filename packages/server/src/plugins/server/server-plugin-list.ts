import type { JsonValue } from '@protobase/schema'

/** A server plugin as the config names it: its package, or the absolute path of its module, and the settings it gets. */
export type ServerPluginOption = { package: string; settings?: Record<string, JsonValue> }

/** The platform's server plugins: package names or absolute module paths separated by commas, run after the config's. */
export const serverPluginsVariable = 'PROTOBASE_SERVER_PLUGINS'

const packageName = /^(@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*(\/[A-Za-z0-9._~-]+)*$/

// A package name, such as @acme/badges or @acme/badges/server, or an absolute path to a module
const checkedEntry = (entry: string, source: string) => {
  if (entry.startsWith('/') || packageName.test(entry)) return entry
  throw new Error(`${source} names "${entry}", which is neither a package name, such as @acme/badges, nor an absolute path to a module`)
}

/**
 * The server plugins the app runs: those `option` lists, then those `PROTOBASE_SERVER_PLUGINS` adds, each once, where
 * it is first listed, so the config's settings stay. An entry that is no package name or absolute path stops startup.
 */
export const serverPluginOptions = (option: readonly ServerPluginOption[] | undefined, env: Readonly<Record<string, string | undefined>>): ServerPluginOption[] => {
  const given = (option ?? []).map((entry) => ({ ...entry, package: checkedEntry(entry.package.trim(), 'serverPlugins') }))
  const listed = (env[serverPluginsVariable] ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '')
    .map((entry) => ({ package: checkedEntry(entry, serverPluginsVariable) }))
  const all = [...given, ...listed]
  return all.filter((entry, index) => all.findIndex((other) => other.package === entry.package) === index)
}

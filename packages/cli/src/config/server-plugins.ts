import { pathToFileURL } from 'node:url'
import type { EnabledServerPlugin } from '@protobase/server'
import { AppError } from '@protobase/server/internal/config'
import { isServerPlugin, serverPluginOptions } from '@protobase/server/internal/project'
import type { MergedConfig } from './merge-config'

/**
 * The server plugins the app runs: each of `serverPlugins` and of `PROTOBASE_SERVER_PLUGINS`, a package of the
 * project's or an absolute module path, loaded for its default export. One whose default export is no server plugin
 * stops startup.
 */
export const projectServerPlugins = async (config: MergedConfig, env: Readonly<Record<string, string | undefined>>): Promise<EnabledServerPlugin[]> => {
  const project = config.sources.at(-1)!.files
  return Promise.all(
    serverPluginOptions(config.serverPlugins, env).map(async ({ package: entry, settings }) => {
      const module = entry.startsWith('/') ? await import(/* @vite-ignore */ pathToFileURL(entry).href) : await project.package(entry)
      const plugin = (module as { default?: unknown }).default
      if (!isServerPlugin(plugin)) throw new AppError(`The server plugin ${entry} has no defineServerPlugin(...) as its default export`)
      return { plugin, ...(settings && { settings }), source: entry }
    }),
  )
}

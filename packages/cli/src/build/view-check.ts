import { existsSync } from 'node:fs'
import path from 'node:path'
import type { DialogModel, PageModel, ShellModel } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { projectResources } from '../config/project-parts'
import type { MergedConfig } from '../config/merge-config'
import { checkViewQueries, configExports } from '@protobase/server'
import { loadDataConfig } from '../project/load-data-config'

/**
 * Fails the build, instead of a page once it asks, when a view filters, counts, sorts or searches by a field that its
 * resource does not mark for it. It loads the config folder once in Node, config/index.ts and config/<dir>/ui.ts with
 * what they import; protobase.config.ts does not run, so the build still needs no secrets and no database. Returns the
 * folder's pages, views, resources, dialogs and shell, which the build reads too.
 */
export const checkViews = async (projectDir: string): Promise<{ pages: PageModel[]; views: ViewModel[]; models: ResourceModel[]; dialogs: DialogModel[]; shell?: ShellModel }> => {
  const configDir = path.join(projectDir, 'config')
  if (!existsSync(path.join(configDir, 'index.ts'))) return { pages: [], views: [], models: [], dialogs: [] }
  const { models, views, pages, dialogs, shell } = await loadDataConfig(configDir, projectDir)
  checkViewQueries(models, views)
  return { pages, views, models, dialogs, ...(shell && { shell }) }
}

/**
 * The pages, views, dialogs and shell of an extension's config folder (`--extend`), which the server counts with the
 * project's, such as for the frames they draw; none when it has no config/index.ts. It loads as the project's, so
 * nothing is written in the extension's folder, which may be read-only.
 */
export const extensionTrees = async (dir: string, projectDir: string) => {
  const configDir = path.join(dir, 'config')
  if (!existsSync(path.join(configDir, 'index.ts'))) return {}
  const { views, pages, dialogs, shell } = await loadDataConfig(configDir, projectDir)
  return { pages, views, dialogs, ...(shell && { shell }) }
}

/** Builders and views of a project with modules, including contributions that depend on module options. */
export const checkProjectViews = async (config: MergedConfig, options?: { builtIn?: boolean }) => {
  const { resources, views, pages, dialogs, shell } = configExports(await projectResources(config, options))
  const models = resources.map((resource) => resource.toModel())
  const viewModels = views.map((view) => view.toModel())
  checkViewQueries(models, viewModels)
  return { models, views: viewModels, pages: pages.map((page) => page.toModel()), dialogs: dialogs.map((dialog) => dialog.toModel()), shell: shell?.toShellModel() }
}

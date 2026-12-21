import { existsSync } from 'node:fs'
import path from 'node:path'
import type { DialogModel, PageModel, ShellModel } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { checkViewQueries } from '@protobase/server'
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

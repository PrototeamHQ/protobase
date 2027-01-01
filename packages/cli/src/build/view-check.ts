import { existsSync } from 'node:fs'
import path from 'node:path'
import { projectResources } from '../config/project-parts'
import type { MergedConfig } from '../config/merge-config'
import { checkViewQueries } from '@protobase/server/internal/project'
import { dataModels, loadDataConfig } from '../project/load-data-config'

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

/**
 * Reads the pages, views and resources the bundle will serve. Fails the build when a view filters, counts, sorts or
 * searches by a field the resource does not mark for it.
 */
export const checkProjectViews = async (config: MergedConfig) => {
  const data = dataModels(await projectResources(config))
  checkViewQueries(data.models, data.views)
  return data
}

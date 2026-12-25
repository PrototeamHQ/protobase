import path from 'node:path'
import { configExports } from '@protobase/server/config-exports'
import { conventionConfig } from './convention'
import { uiDirs } from './convention-files'
import { importProjectFiles } from './import-project-file'

/** The app models from the exports of one config folder or from composed project exports. */
export const dataModels = (exports: Record<string, unknown>) => {
  const { resources, views, pages, dialogs, shell } = configExports(exports)
  return {
    models: resources.map((resource) => resource.toModel()),
    views: views.map((view) => view.toModel()),
    pages: pages.map((page) => page.toModel()),
    dialogs: dialogs.map((dialog) => dialog.toModel()),
    ...(shell && { shell: shell.toShellModel() }),
  }
}

/**
 * The resources, views, pages, dialogs and shell of a config folder, as the config module has them by convention: config/index.ts and
 * every config/<dir>/ui.ts, of the project in `projectDir`. Only those files and what they import run, not
 * protobase.config.ts, which may need secrets.
 */
export const loadDataConfig = async (configDir: string, projectDir: string) => {
  const dirs = uiDirs(configDir)
  const [index, ...ui] = await importProjectFiles([path.join(configDir, 'index.ts'), ...dirs.map((dir) => path.join(configDir, dir, 'ui.ts'))], projectDir)
  const config = conventionConfig(index!, dirs.map((dir, i): [string, Record<string, unknown>] => [dir, ui[i]!]))
  return dataModels(config)
}

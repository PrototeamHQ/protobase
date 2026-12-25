import { existsSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { conventionConfig } from '../project/convention'
import { localeFiles, uiDirs } from '../project/convention-files'
import { functionFiles } from '../project/functions-folder'
import { packageEntry } from './package-entry'
import type { ImportModules } from './read-config'

type Module = Record<string, unknown>

/**
 * The project's code the framework finds by its path, beside the config: in a project's folder, or as a bundle
 * carries it. Each loads only when asked for.
 */
export type ProjectFiles = {
  /** The resources, views and pages: config/index.ts with every config/<dir>/ui.ts and locales/; `undefined` without config/index.ts or locales/. */
  resources?: () => Promise<Module>
  /** The API functions: one per file in ./functions, each its file's default export. */
  functions: Record<string, () => Promise<Module>>
  /** One file by its path in the project, such as `jobs/send-invoice.ts`; `undefined` when there is none. */
  module: (file: string) => (() => Promise<Module>) | undefined
  /** The convention's files in a folder, or every file under it when recursive, sorted by path. */
  folder: (folder: string, options?: { recursive?: boolean }) => string[]
  /** A package the config names, such as `sharp` for `files.images`, from the project's dependencies. */
  package: (name: string) => Promise<Module>
}

// The TypeScript files of one folder of the project, tests and declarations left out, by their path in the project.
const folderFiles = (projectDir: string, folder: string) =>
  existsSync(path.join(projectDir, folder)) ? readdirSync(path.join(projectDir, folder)).filter((name) => name.endsWith('.ts') && !/\.(test|d)\.ts$/.test(name)).map((name) => `${folder}/${name}`).sort() : []

const nestedFiles = (projectDir: string, folder: string) => {
  const dir = path.join(projectDir, folder)
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return []
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => path.relative(projectDir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort()
}

/** The files the conventions name besides resources and functions, which a bundle carries for its serve runtime. */
export const conventionModules = (projectDir: string) => {
  const inFolder = (folder: string) => folderFiles(projectDir, folder)
  const files = ['auth/hooks.ts', 'auth/authenticate.ts', 'auth/mailer.ts', 'config/roles.ts', 'assistant/tools.ts', 'mcp/tools.ts', 'audit/queue.ts', 'webhooks/owner-roles.ts', 'notifications/store.ts', 'notifications/history-store.ts', 'notifications/senders.ts']
  return [...inFolder('jobs'), ...inFolder('derived'), ...inFolder('hooks'), ...inFolder('files'), ...inFolder('workflows/plugins'), ...files.filter((file) => existsSync(path.join(projectDir, file)))].sort()
}

/** The code in the project's folder `projectDir`, loaded with `importModules`. */
export const sourceFiles = (projectDir: string, importModules: ImportModules, configDir = path.join(projectDir, 'config')): ProjectFiles => {
  const index = path.join(configDir, 'index.ts')
  const one = (file: string) => async () => (await importModules([file]))[0]!
  const hasIndex = existsSync(index)
  const locales = localeFiles(projectDir)
  return {
    // locales/ alone, without config/index.ts, still gives the app its texts
    ...((hasIndex || locales.length > 0) && {
      resources: async () => {
        const dirs = hasIndex ? uiDirs(configDir) : []
        const loaded = await importModules([...(hasIndex ? [index] : []), ...dirs.map((dir) => path.join(configDir, dir, 'ui.ts')), ...locales.map((locale) => locale.file)])
        const indexExports = hasIndex ? loaded.shift()! : {}
        const texts = loaded.slice(dirs.length).map((json, i): [string, string, Module] => [locales[i]!.language, locales[i]!.namespace, json!])
        return conventionConfig(indexExports, dirs.map((dir, i): [string, Module] => [dir, loaded[i]!]), [], texts)
      },
    }),
    functions: Object.fromEntries(functionFiles(projectDir).map(({ name, file }) => [name, one(file)])),
    module: (file) => (existsSync(path.join(projectDir, file)) ? one(path.join(projectDir, file)) : undefined),
    folder: (folder, { recursive = false } = {}) => recursive ? nestedFiles(projectDir, folder) : folderFiles(projectDir, folder),
    package: (name) => import(/* @vite-ignore */ pathToFileURL(packageEntry(name, projectDir)).href),
  }
}

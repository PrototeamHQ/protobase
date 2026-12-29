import { randomUUID } from 'node:crypto'
import { chmod, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { configFileOf, readConfigFile } from '../config/read-config'
import { loadSourceConfig } from '../config/source-config'
import { withProjectConfigLock } from '../project/config-lock'
import { migrationsDir } from '../migration/migrate-project'
import { pendingModuleSteps, requireFinishedModuleForgets } from './migrations'
import { importProjectFiles } from '../project/import-project-file'
import { selectModules } from './selection'
import { readModuleSettings } from './settings'

export const configName = 'protobase.config.ts'
export const initialConfig = "import { defineConfig } from '@protobase/config'\n\nexport default defineConfig({ modules: [] })\n"

export const importPath = (from: string, file: string) => {
  const relative = path.relative(from, file).split(path.sep).join('/')
  return relative.startsWith('../') ? relative : `./${relative}`
}

/** Inspect an existing selection even if a constructor option or a module dependency needs fixing. */
export const readSelection = async (
  dir: string, { file = configFileOf(dir), configText, useInstalledSettings = false }: { file?: string; configText?: string; useInstalledSettings?: boolean } = {},
) => selectModules(file ? [{
  label: path.basename(file),
  config: await readConfigFile(file, { command: 'tool', root: dir, env: process.env },
    (files) => importProjectFiles(files, dir, undefined, { readOnly: true, configText }), configText),
}] : [], { checkOptions: false, ...(useInstalledSettings && { installed: await readModuleSettings(dir) }) })

/** Load an edited config from memory using the normal source and migration checks. */
export const validateConfig = async (
  dir: string, configText: string, allowUnmetDependencies = false,
  options: { env?: Record<string, string | undefined>; adding?: boolean } = {},
) => {
  const config = await loadSourceConfig(dir, { command: 'tool', configText, readOnly: true, allowUnmetDependencies, ...options })
  await pendingModuleSteps(path.join(dir, migrationsDir), config.appModules)
  return config
}

const checkUnchanged = async (dir: string, file: string, before: string | undefined) => {
  const found = configFileOf(dir)
  if (found !== (before === undefined ? undefined : file) || (found && await readFile(found, 'utf8') !== before)) {
    throw new Error(`${file} changed while editing. Review it and run the command again.`)
  }
}

export const withConfigEdit = <T>(dir: string, file: string, before: string | undefined, edit: () => Promise<T>) =>
  withProjectConfigLock(dir, async () => {
    await checkUnchanged(dir, file, before)
    await requireFinishedModuleForgets(dir, path.join(dir, migrationsDir))
    return await edit()
  })

export const replaceConfig = async (dir: string, file: string, before: string | undefined, text: string) => {
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    await writeFile(temp, text, { flag: 'wx', ...(before !== undefined && { mode: 0o600 }) })
    await checkUnchanged(dir, file, before)
    if (before !== undefined) await chmod(temp, (await stat(file)).mode & 0o777)
    await rename(temp, file)
  } finally {
    await rm(temp, { force: true })
  }
}

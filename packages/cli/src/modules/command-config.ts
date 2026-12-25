import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { configFileOf, readConfigFile } from '../config/read-config'
import { loadSourceConfig } from '../config/source-config'
import { lockFile } from '../db/lock-file'
import { migrationsDir } from '../migration/migrate-project'
import { pendingModuleSteps, requireFinishedModuleForgets } from './migrations'
import { importProjectFiles } from '../project/import-project-file'
import { selectModules } from './selection'

export const configName = 'protobase.config.ts'
export const initialConfig = "import { defineConfig } from '@protobase/config'\n\nexport default defineConfig({ modules: [] })\n"

export const importPath = (from: string, file: string) => {
  const relative = path.relative(from, file).split(path.sep).join('/')
  return relative.startsWith('.') ? relative : `./${relative}`
}

const importer = (dir: string, file?: string, configText?: string) => (files: string[]) =>
  importProjectFiles(files, dir, undefined, { readOnly: true, ...(files[0] === file && { configText }) })

/** Inspect an existing selection even if a constructor option or a module dependency needs fixing. */
export const readSelection = async (dir: string, file = configFileOf(dir)) => selectModules(file ? [{
  label: path.basename(file),
  config: await readConfigFile(file, { command: 'tool', root: dir, env: process.env }, importer(dir)),
}] : [], { checkOptions: false })

/** Load an edited config from memory using the normal source and migration checks. */
export const validateConfig = async (dir: string, file: string, configText: string, allowUnmetDependencies = false) => {
  const config = await loadSourceConfig(dir, { command: 'tool', configText, importModules: importer(dir, file, configText), readOnly: true, allowUnmetDependencies })
  await pendingModuleSteps(path.join(dir, migrationsDir), config.appModules)
  return config
}

const checkUnchanged = async (dir: string, file: string, before: string | undefined) => {
  const found = configFileOf(dir)
  if (found !== (before === undefined ? undefined : file) || (found && await readFile(found, 'utf8') !== before)) {
    throw new Error(`${file} changed while editing. Review it and run the command again.`)
  }
}

export const withConfigEdit = async <T>(dir: string, file: string, before: string | undefined, edit: () => Promise<T>) => {
  const key = createHash('sha256').update(await realpath(dir)).digest('hex')
  const unlock = lockFile(path.join(tmpdir(), `protobase-config-edit-${key}`), 15_000, `Another command is editing ${file}. Wait for it to finish.`)
  try {
    await checkUnchanged(dir, file, before)
    await requireFinishedModuleForgets(dir, path.join(dir, migrationsDir))
    return await edit()
  } finally {
    unlock()
  }
}

export const replaceConfig = async (dir: string, file: string, before: string | undefined, text: string) => {
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    await writeFile(temp, text, { flag: 'wx' })
    if (before !== undefined && existsSync(file)) await chmod(temp, (await stat(file)).mode & 0o777)
    await checkUnchanged(dir, file, before)
    await rename(temp, file)
  } finally {
    await rm(temp, { force: true })
  }
}

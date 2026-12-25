import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { AppModule } from '@protobase/config'
import { moduleMigrationPrefix, recordId, sqlHash, textBeforeRecord } from '../migration/record/record-block'
import { readMigrationFiles } from '../migration/snapshot/migration-files'
import { nextSnapshot } from '../migration/snapshot/next-snapshot'
import { readSnapshot, writeSnapshot } from '../migration/snapshot/snapshot-file'
import { writeMigrationFile } from '../migration/snapshot/write-file'
import { checkUnique } from '../config/merge-config'
import { splitDump } from '../supabase/statements'
import { protobaseVersion } from '../version/version'
import { moduleKey } from './manifest'
import { moduleFolder } from './source'

const originLine = /^-- protobase:module (.+)$/m
const stepsFolder = 'migrations'

const recordedSteps = async (dir: string) => {
  const records = new Map<string, string>()
  for (const { text: recorded, file } of await readMigrationFiles(dir)) {
    const text = recorded.replaceAll('\r\n', '\n')
    const origin = originLine.exec(text)
    const id = recordId(text)
    if (!origin && !id?.startsWith(moduleMigrationPrefix)) continue
    const { module, step, hash } = JSON.parse(origin?.[1] ?? '{}')
    if (!origin || typeof module !== 'string' || typeof step !== 'string' || id !== stepId(module, step) || hash !== sqlHash(textBeforeRecord(text).slice(origin.index + origin[0].length + 1, -1))) {
      throw new Error(`${file} has a changed module migration; restore the recorded file and put further changes in a new migration`)
    }
    if (records.has(id!)) throw new Error(`Module migration ${module}/${step} was recorded more than once; keep its original numbered file`)
    records.set(id!, hash)
  }
  return records
}

const stepId = (module: string, step: string) => `${moduleMigrationPrefix}${encodeURIComponent(module)}/${step}`

const sourceSteps = async (module: AppModule) => {
  const dir = path.join(moduleFolder(module), stepsFolder)
  if (!existsSync(dir)) return []
  const { manifest } = module
  const key = moduleKey(manifest)
  const files = (await readdir(dir)).filter((file) => file.endsWith('.sql')).sort()
  return Promise.all(files.map(async (file) => {
    if (!/^\d+_[a-z0-9][a-z0-9_-]*\.sql$/.test(file)) throw new Error(`${key}: name its SQL step ${file} like 001_create_tables.sql`)
    const original = await readFile(path.join(dir, file), 'utf8')
    const sql = (module.migration?.(file, original) ?? original).replaceAll('\r\n', '\n')
    if (originLine.test(sql) || recordId(sql)) throw new Error(`${key}/${file} contains a reserved Protobase migration marker`)
    const id = stepId(key, file)
    return { id, file, name: `${manifest.id}_${file.slice(0, -4)}`, origin: { module: key, version: manifest.version, step: file, hash: sqlHash(sql) }, sql }
  }))
}

const identifier = `("(?:[^"]|"")+"|[a-z_][a-z0-9_$]*)`
const createTable = new RegExp(`^create\\s+(?:unlogged\\s+)?table\\s+(?:if\\s+not\\s+exists\\s+)?${identifier}(?:\\s*\\.\\s*${identifier})?`, 'i')
const identifierValue = (value: string) => value.startsWith('"') ? value.slice(1, -1).replaceAll('""', '"') : value.toLowerCase()

/** Also checks tables created by plain SQL steps that no resource exposes. */
export const checkModuleSqlTables = async (modules: readonly AppModule[]) => {
  const sources = await Promise.all(modules.map(sourceSteps))
  const tables = sources.flatMap((steps) => steps.flatMap(({ origin, sql }) =>
    splitDump(`${sql}\n;`).filter(({ kind }) => kind === 'statement').flatMap(({ text }) => {
      const match = createTable.exec(text)
      if (!match) return []
      const name = `${match[2] ? identifierValue(match[1]!) : 'public'}.${identifierValue(match[2] ?? match[1]!)}`
      return [{ name, value: origin.module, label: `module "${origin.module}"` }]
    }),
  ))
  checkUnique('The table', tables, { acrossSources: true })
}

export const pendingModuleSteps = async (dir: string, modules: readonly AppModule[] = []) => {
  const [recorded, sources] = await Promise.all([recordedSteps(dir), Promise.all(modules.map(sourceSteps))])
  // A step number is its phase. Use dependency order within a phase, so mutually dependent modules can create
  // their own tables in phase 001 and add foreign keys in phase 002.
  const steps = sources.flat().sort((a, b) => Number(a.file.split('_')[0]) - Number(b.file.split('_')[0]))
  return steps.filter(({ id, origin }) => {
    const hash = recorded.get(id)
    if (hash !== undefined && hash !== origin.hash) {
      throw new Error(`Module migration ${origin.module}/${origin.step} has changed since it was recorded; keep the original SQL and put the change in a new step or app migration`)
    }
    return hash === undefined
  })
}

export const recordModuleSteps = async (projectDir: string, dir: string, steps: Awaited<ReturnType<typeof pendingModuleSteps>>) => {
  const written: string[] = []
  const recorded = await recordedSteps(dir)
  for (const { id, name, origin, sql } of steps) {
    if (recorded.get(id) === origin.hash) continue
    if (recorded.has(id)) throw new Error(`Module migration ${origin.module}/${origin.step} was recorded with different SQL`)
    const additive = /^-- protobase:additive$/m.test(sql)
    written.push(await writeMigrationFile(projectDir, dir, {
      name, body: `-- protobase:module ${JSON.stringify(origin)}\n${sql}`,
      kind: { custom: false, additive, breaksOlderCode: /^-- protobase:breaks-older-code$/m.test(sql) }, additive, inherits: true,
    }, { previous: undefined, auth: undefined, modules: undefined, organizations: { on: false }, protobaseVersion }, id))
  }
  return written
}

export const requireRecordedModuleSteps = async (dir: string, modules?: readonly AppModule[]) => {
  const pending = await pendingModuleSteps(dir, modules)
  if (pending.length) throw new Error(`Module migrations have not been recorded: ${pending.map(({ origin }) => `${origin.module}/${origin.step}`).join(', ')}. Run protobase migration and commit the numbered files.`)
}


/** Record enabled app modules beside the framework schema, keeping the entries of disabled modules. */
export const recordModuleVersions = async (projectDir: string, modules: readonly AppModule[], newId: () => string) => {
  if (!modules.length) return
  const previous = await readSnapshot(projectDir)
  const snapshot = previous ?? nextSnapshot(undefined, undefined, undefined, { on: false }, { id: newId() }, protobaseVersion)
  const appModules = { ...snapshot.decisions.appModules }
  let changed = false
  for (const { manifest } of modules) {
    const key = moduleKey(manifest)
    if (appModules[key]?.version === manifest.version) continue
    appModules[key] = { ...appModules[key], version: manifest.version }
    changed = true
  }
  if (changed) await writeSnapshot(projectDir, { ...snapshot, decisions: { ...snapshot.decisions, appModules } })
}

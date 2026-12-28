import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { AppModule } from '@protobase/config'
import { recordId } from '../migration/record/record-block'
import { nextSnapshot } from '../migration/snapshot/next-snapshot'
import { readSnapshot, writeSnapshot } from '../migration/snapshot/snapshot-file'
import { writeMigrationFile } from '../migration/snapshot/write-file'
import { checkUnique } from '../config/merge-config'
import { splitDump } from '../supabase/statements'
import { protobaseVersion } from '../version/version'
import { moduleHistory, originLine, stepId, unfinishedForget } from './migration-history'
import { moduleSqlHash, renderModuleSql } from './module-sql'
import { moduleKey } from './manifest'
import { moduleFolder } from './source'
import type { Selection } from './selection'
import type { Snapshot } from '../migration/snapshot/snapshot-file'

const stepsFolder = 'migrations'

const sourceSteps = async (module: AppModule) => {
  const dir = path.join(moduleFolder(module), stepsFolder)
  if (!existsSync(dir)) return []
  const { manifest } = module
  const key = moduleKey(manifest)
  const files = (await readdir(dir)).filter((file) => file.endsWith('.sql')).sort()
  return Promise.all(files.map(async (file) => {
    if (!/^\d+_[a-z0-9][a-z0-9_-]*\.sql$/.test(file)) throw new Error(`${key}: name its SQL step ${file} like 001_create_tables.sql`)
    const original = await readFile(path.join(dir, file), 'utf8')
    const sql = renderModuleSql(module, file, original)
    if (originLine.test(sql) || recordId(sql) || /^-- protobase:forget-module /m.test(sql)) throw new Error(`${key}/${file} contains a reserved Protobase migration marker`)
    return { file, source: original, name: `${manifest.id}_${file.slice(0, -4)}`, origin: { module: key, version: manifest.version, step: file, hash: moduleSqlHash(sql) }, sql }
  }))
}

export const moduleStepSources = (modules: readonly AppModule[] = []) => Promise.all(modules.map(sourceSteps))

const identifier = `("(?:[^"]|"")+"|[a-z_][a-z0-9_$]*)`
const createTable = new RegExp(`^create\\s+(?:unlogged\\s+)?table\\s+(?:if\\s+not\\s+exists\\s+)?${identifier}(?:\\s*\\.\\s*${identifier})?`, 'i')
const identifierValue = (value: string) => value.startsWith('"') ? value.slice(1, -1).replaceAll('""', '"') : value.toLowerCase()

/** Also checks tables created by plain SQL steps that no resource exposes. */
export const checkModuleSqlTables = async (modules: readonly AppModule[]) => {
  const sources = await moduleStepSources(modules)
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

type SourceSteps = Awaited<ReturnType<typeof moduleStepSources>>

export const pendingModuleSteps = async (dir: string, modules: readonly AppModule[] = [], prepared?: SourceSteps) => {
  const [history, sources] = await Promise.all([moduleHistory(dir), prepared ?? moduleStepSources(modules)])
  // A step number is its phase. Within a phase, use dependency order.
  const steps = sources.flat().sort((a, b) => Number(a.file.split('_')[0]) - Number(b.file.split('_')[0]))
  return steps.flatMap((step) => {
    const { origin, file } = step
    const installation = history.forgotten.get(origin.module)?.id
    const id = stepId(origin.module, file, installation)
    const recorded = history.records.get(id)
    if (recorded && recorded.hash !== origin.hash) {
      throw new Error(`Module migration ${origin.module}/${origin.step} has changed since it was recorded; keep the original SQL and put the change in a new step or app migration`)
    }
    return recorded ? [] : [{ ...step, id, installation }]
  })
}

export const recordModuleSteps = async (projectDir: string, dir: string, steps: Awaited<ReturnType<typeof pendingModuleSteps>>) => {
  const written: string[] = []
  const { records, forgotten } = await moduleHistory(dir)
  for (const { id, name, origin, sql, installation } of steps) {
    if (installation !== forgotten.get(origin.module)?.id) throw new Error(`Migration history for ${origin.module} changed. Run protobase migration again.`)
    const recorded = records.get(id)
    if (recorded?.hash === origin.hash) continue
    if (recorded) throw new Error(`Module migration ${origin.module}/${origin.step} was recorded with different SQL`)
    const additive = /^-- protobase:additive$/m.test(sql)
    written.push(await writeMigrationFile(projectDir, dir, {
      name, body: `-- protobase:module ${JSON.stringify(origin)}\n${sql}`,
      kind: { custom: false, additive, breaksOlderCode: /^-- protobase:breaks-older-code$/m.test(sql) }, additive, inherits: true,
    }, { previous: undefined, auth: undefined, modules: undefined, organizations: { on: false }, protobaseVersion }, id))
  }
  return written
}

export const requireRecordedModuleSteps = async (dir: string, modules?: readonly AppModule[], prepared?: SourceSteps) => {
  const pending = await pendingModuleSteps(dir, modules, prepared)
  if (pending.length) throw new Error(`Module migrations have not been recorded: ${pending.map(({ origin }) => `${origin.module}/${origin.step}`).join(', ')}. Run protobase migration and commit the numbered files.`)
}


const unfinishedForgets = (previous: Awaited<ReturnType<typeof readSnapshot>>, history: Awaited<ReturnType<typeof moduleHistory>>) =>
  [...history.forgotten].flatMap(([key, { id, file }]) => {
    const installed = previous?.decisions.appModules?.[key]
    return installed && installed.installation !== id && !history.versions.has(key) ? [unfinishedForget(file, key)] : []
  })

/** Generation must leave the interrupted draft for the operator to discard. */
export const requireFinishedModuleForgets = async (projectDir: string, dir: string) => {
  const previous = await readSnapshot(projectDir)
  if (!Object.keys(previous?.decisions.appModules ?? {}).length) return
  const issues = unfinishedForgets(previous, await moduleHistory(dir))
  if (issues.length) throw new Error(issues.join('\n'))
}

const moduleVersions = async (projectDir: string, dir: string, selections: readonly Selection[]) => {
  const [previous, history] = await Promise.all([readSnapshot(projectDir), moduleHistory(dir)])
  const before = previous?.decisions.appModules
  const appModules = new Map<string, NonNullable<Snapshot['decisions']['appModules']>[string]>(
    [...history.versions].map(([key, version]) => [key, { ...version, settings: {} }]),
  )
  for (const [key, version] of Object.entries(before ?? {})) {
    if (version.installation === history.forgotten.get(key)?.id) appModules.set(key, version)
  }
  for (const { module: { manifest }, settings } of selections) {
    const key = moduleKey(manifest)
    const installation = history.forgotten.get(key)?.id
    appModules.set(key, { version: manifest.version, ...(installation && { installation }), settings })
  }
  const written = Object.fromEntries([...appModules].sort(([a], [b]) => a.localeCompare(b)))
  return { previous, written, changed: JSON.stringify(written) !== JSON.stringify(before ?? {}), unfinished: unfinishedForgets(previous, history) }
}

/** Reconcile the snapshot with the numbered files, then note the versions of modules in this config. */
export const recordModuleVersions = async (projectDir: string, dir: string, selections: readonly Selection[], newId: () => string) => {
  const { previous, written, changed, unfinished } = await moduleVersions(projectDir, dir, selections)
  if (unfinished.length) throw new Error(unfinished.join('\n'))
  if (!changed) return
  const snapshot = previous ?? nextSnapshot(undefined, undefined, undefined, { on: false }, { id: newId() }, protobaseVersion)
  await writeSnapshot(projectDir, { ...snapshot, decisions: { ...snapshot.decisions, appModules: written } })
}

/** A read-only check can report when the module records need to be refreshed from their SQL files. */
export const checkModuleVersions = async (projectDir: string, dir: string, selections: readonly Selection[] = []) => {
  const { changed, unfinished } = await moduleVersions(projectDir, dir, selections)
  if (unfinished.length) return unfinished
  if (changed) {
    return ['App module history in protobase.snapshot.json needs to be refreshed. Run protobase migration and commit the snapshot.']
  }
  return []
}

export const requireRecordedModuleVersions = async (projectDir: string, dir: string, selections?: readonly Selection[]) => {
  const issues = await checkModuleVersions(projectDir, dir, selections)
  if (issues.length) throw new Error(issues.join('\n'))
}

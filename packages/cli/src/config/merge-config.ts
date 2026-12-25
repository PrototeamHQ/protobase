import type { Selection } from '../modules/selection'
import type { AppModule, FilesConfig, ProtobaseConfig } from '@protobase/config'
import { AppError, type JobDeclaration } from '@protobase/server'
import type { ProjectFiles } from './project-files'

/** A config, with the folder whose code its conventions find and the name errors give it. */
export type ConfigSource = { config: ProtobaseConfig; files: ProjectFiles; label: string; module?: AppModule }

/** Where a declared thing's code is found, and the config that declared it. */
export type Found = { files: ProjectFiles; label: string; module?: AppModule }

/**
 * Several configs as one: the extensions' first, the app's own last. Data is the last config's that sets it; jobs and
 * write hooks keep the folder whose conventions find their code.
 */
export type MergedConfig = Omit<ProtobaseConfig, 'jobs' | 'writeHooks'> & {
  /** Every config's folder, in merge order: their resources and functions all count. */
  sources: Found[]
  appModules?: AppModule[]
  moduleSelections?: Selection[]
  /** The source for auth/hooks.ts and auth/mailer.ts, with app and module clashes checked during merge. */
  authFiles?: ProjectFiles
  jobs: Record<string, Found & { declaration: JobDeclaration }>
  /** The write hooks by name, in order. */
  writeHooks: Array<Found & { name: string }>
}

// The objects' keys, each with the last value that is not undefined.
const lastSet = <T extends object>(objects: T[]): T =>
  Object.fromEntries(objects.flatMap((object) => Object.entries(object)).filter(([, value]) => value !== undefined)) as T

/** A name defined by two different values in two configs is an error naming both. */
export const checkUnique = (kind: string, entries: Array<{ name: string; value: unknown; label: string }>, { acrossSources = false, strict = false } = {}) => {
  const seen = new Map<string, { value: unknown; label: string }>()
  for (const { name, value, label } of entries) {
    const first = seen.get(name)
    if (first && (!acrossSources || first.label !== label) && (strict || first.value !== value)) {
      throw new AppError(`${kind} "${name}" is defined twice, ${first.label === label ? `in ${label}` : `by ${first.label} and by ${label}`}; rename one of them`)
    }
    if (!first) seen.set(name, { value, label })
  }
}

// Providers and the app's own media types are named things: each name once. Trusted hosts add up. Everything else is the last config's that sets it.
const mergedFiles = (sources: ConfigSource[]): FilesConfig | undefined => {
  const all = sources.flatMap(({ config, label }) => (config.files ? [{ files: config.files, label }] : []))
  if (all.length === 0) return undefined
  const providers = all.flatMap(({ files, label }) => Object.entries(files.providers ?? {}).map(([name, value]) => ({ name, value, label })))
  checkUnique('The file provider', providers)
  const types = all.flatMap(({ files, label }) => Object.entries(files.types ?? {}).map(([name, value]) => ({ name, value, label })))
  checkUnique('The file type', types)
  const trustedHosts = [...new Set(all.flatMap(({ files }) => files.trustedHosts ?? []))]
  const { providers: _, trustedHosts: __, types: ___, ...rest } = lastSet(all.map(({ files }) => files))
  return {
    ...rest,
    ...(providers.length > 0 && { providers: Object.fromEntries(providers.map(({ name, value }) => [name, value])) }),
    ...(types.length > 0 && { types: Object.fromEntries(types.map(({ name, value }) => [name, value])) }),
    ...(trustedHosts.length > 0 && { trustedHosts }),
  }
}

const authConventions = ['auth/hooks.ts', 'auth/mailer.ts']

const signInFiles = (sources: ConfigSource[], data: Pick<ProtobaseConfig, 'auth' | 'authenticate'>) => {
  const app = sources.at(-1)
  const modules = sources.filter(({ module }) => module)
  const existing = sources.findLast(({ config, module }) => !module && config.auth) ?? app
  if (!modules.length || !app || !existing) return existing?.files
  const appAuth = sources.findLast(({ config, module }) => !module && config.auth !== undefined)?.config.auth
  const appAuthenticate = sources.findLast(({ config, module }) => !module && config.authenticate !== undefined)?.config.authenticate
  const owned = new Map(authConventions.map((file) => [file, app.files.module(file)]))
  if (appAuth === undefined && !appAuthenticate?.jwksUrl && [...owned.values()].some(Boolean)
    && (data.auth === false || (data.auth === undefined && data.authenticate?.jwksUrl))) data.auth = {}
  const loaders = new Map(authConventions.map((name) => {
    const appFile = owned.get(name)
    const first = appFile ?? existing.files.module(name)
    const declarations = modules.flatMap(({ files, label }) => {
      const value = files.module(name)
      return value ? [{ name, value, label }] : []
    })
    if (first) declarations.unshift({ name, value: first, label: appFile ? app.label : existing.label })
    checkUnique('The auth file', declarations, { strict: true })
    return [name, declarations[0]?.value] as const
  }))
  return { ...existing.files, module: (file: string) => loaders.has(file) ? loaders.get(file) : existing.files.module(file) }
}

/**
 * One config from several, the app's own last. Jobs and file providers are named things: one name declared by two
 * configs is an error naming both. Write hooks run in the same order. Every other value is the last config's that sets
 * it, so the app's own wins.
 */
export const mergeConfig = (...sources: ConfigSource[]): MergedConfig => {
  // Every key but the named things, each the last config's that sets it.
  const data = lastSet(sources.map(({ config: { jobs: _, writeHooks: __, files: ___, ...rest } }) => rest))
  const jobs = sources.flatMap(({ config, files, label }) => Object.entries(config.jobs ?? {}).map(([name, declaration]) => ({ name, value: declaration, files, label })))
  checkUnique('The job', jobs, { strict: sources.some(({ module }) => module !== undefined) })
  const files = mergedFiles(sources)
  const authFiles = signInFiles(sources, data)
  return {
    ...data,
    ...(files && { files }),
    ...(authFiles && { authFiles }),
    sources: sources.map(({ files, label, module }) => ({ files, label, ...(module && { module }) })),
    jobs: Object.fromEntries(jobs.map(({ name, value, files, label }) => [name, { declaration: value, files, label }])),
    writeHooks: sources.flatMap(({ config, files, label }) => (config.writeHooks ?? []).map((name) => ({ name, files, label }))),
  }
}

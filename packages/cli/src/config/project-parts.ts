import { isDialogDefinition, isPageDefinition } from '@protobase/layout'
import { AppError } from '@protobase/server/internal/config'
import { defineRoles, type RoleEntry } from '@protobase/schema'
import { isFormTemplate } from '@protobase/schema/internal'
import type { AdminOptions, AssistantTool, AuditQueue, DerivedCompute, DeviceStore, FileProvider, FilesOptions, FunctionSource, HistoryStore, JobDefinition, JobRun, McpTool, NotificationsOptions, PipelineHook, PushSender, WebhooksOptions, WorkflowsOptions } from '@protobase/server'
import { checkNotificationsOptions, declaredJob, fileProviderOf, isSubscription, mcpToolProviders, type McpToolsFor } from '@protobase/server/internal/project'
import { composeResourceExtensions } from '../modules/resource-extensions'
import { checkUnique, type MergedConfig } from './merge-config'
import { configuredResourceModules } from './project-built-ins'
import type { ConventionFile } from './convention-modules'

// What a merged config describes, with the project's code its conventions find, loaded when a command needs it: each
// part loads only its own files.

type Exportable = { toModel?: () => { name?: unknown }; recordSchema?: unknown; toUserMenuModel?: unknown }

type LabeledModule = { module: Record<string, unknown>; label: string }

/** The config modules' exports as one module: every value once, under a key no other config uses. */
export const mergedModule = (modules: LabeledModule[]) => {
  const exports = modules.flatMap(({ module, label }) => Object.entries(module).map(([key, value]) => ({ key, value, label })))
  const values = exports.map((entry) => ({ ...entry, value: entry.value as Exportable }))
  checkUnique('The resource', values.filter(({ value }) => typeof value?.recordSchema === 'function' && typeof value.toModel === 'function').map(({ value, label }) => ({ name: String(value.toModel!().name), value, label })))
  checkUnique('The page', exports.filter(({ value }) => isPageDefinition(value)).map(({ value, label }) => ({ name: (value as { name: string }).name, value, label })))
  checkUnique('The dialog', exports.filter(({ value }) => isDialogDefinition(value)).map(({ value, label }) => ({ name: (value as { name: string }).name, value, label })))
  checkUnique('The subscription', exports.filter(({ value }) => isSubscription(value)).map(({ value, label }) => ({ name: (value as { name: string }).name, value, label })))
  checkUnique('The form template', exports.filter(({ value }) => isFormTemplate(value)).map(({ value, label }) => ({ name: (value as { name: string }).name, value, label })))
  const menus = values.filter(({ value }) => typeof value?.toUserMenuModel === 'function')
  if (new Set(menus.map(({ value }) => value)).size > 1) throw new AppError(`Only one config may export a user menu; ${menus.map(({ label }) => label).join(' and ')} each do`)

  const merged: Record<string, unknown> = {}
  const own = modules.at(-1)?.label
  for (const { key, value, label } of exports) {
    if (Object.values(merged).includes(value)) continue
    merged[label === own ? key : `${label}:${key}`] = value
  }
  return merged
}

/** The resources, views, pages and subscriptions of every config's config/ folder, after the pages of `webhooks` and `workflows`. */
export const projectResources = async (config: MergedConfig, { builtIn = true, allowUnmetDependencies = false } = {}) => {
  const sources = await Promise.all(config.sources.flatMap((source) =>
    source.files.resources ? [source.files.resources().then((exports) => ({ ...source, exports }))] : []))
  const configured = configuredResourceModules(config)
  const effective = allowUnmetDependencies ? sources : await composeResourceExtensions(config, configured, sources)
  const modules = effective.map(({ exports, label }) => ({ module: exports, label }))
  return mergedModule([...(builtIn ? configured : []), ...modules])
}

/** The declared jobs, each run by the default export of its jobs/<name>.ts, loaded on its first run; schedules in the app's `timezone` unless a job names its own. */
export const projectJobs = (config: MergedConfig): JobDefinition[] =>
  Object.entries(config.jobs).map(([name, { declaration, files, label }]) => {
    const load = files.module(`jobs/${name}.ts`)
    if (!load) throw new AppError(`The job "${name}" of ${label} has no jobs/${name}.ts: write what it does there, as its default export`)
    const timezone = declaration.timezone ?? config.timezone
    return declaredJob(name, { ...declaration, ...(timezone && { timezone }) }, async () => (await load()).default as JobRun)
  })

/**
 * The compute functions of the derived values, each the default export of derived/<resource>.<name>.ts in a config's
 * folder, by that name, loaded on its first run.
 */
export const projectDerived = (config: MergedConfig): Record<string, DerivedCompute> => {
  const all = config.sources.flatMap(({ files, label }) => files.folder('derived').map((file) => ({ name: file.slice('derived/'.length, -'.ts'.length), value: files.module(file)!, label })))
  checkUnique('The derived value', all)
  return Object.fromEntries(
    all.map(({ name, value: load }) => {
      let compute: Promise<DerivedCompute> | undefined
      return [name, async (key: string, context: Parameters<DerivedCompute>[1]) => (await (compute ??= load().then((module) => module.default as DerivedCompute)))(key, context)]
    }),
  )
}

/** The API functions of every config's functions/ folder by name, each its file's default export. */
/** Whether the project has API functions, read from its file names alone. */
export const hasFunctions = (config: MergedConfig) => config.sources.some(({ files }) => Object.keys(files.functions).length > 0)

export const projectFunctions = async (config: MergedConfig): Promise<Record<string, FunctionSource> | undefined> => {
  const all = config.sources.flatMap(({ files, label }) => Object.entries(files.functions).map(([name, load]) => ({ name, value: load, label })))
  if (all.length === 0) return undefined
  checkUnique('The function', all)
  return Object.fromEntries(await Promise.all(all.map(async ({ name, value }) => [name, (await value()).default as FunctionSource] as const)))
}

/** The write hooks by name, each the default export of hooks/<name>.ts, loaded on its first write. */
export const projectWriteHooks = (config: MergedConfig): PipelineHook[] =>
  config.writeHooks.map(({ name, files, label }) => {
    const load = files.module(`hooks/${name}.ts`)
    if (!load) throw new AppError(`The write hook "${name}" of ${label} has no hooks/${name}.ts: write it there, as its default export`)
    let hook: Promise<PipelineHook> | undefined
    return async (event, trx) => (await (hook ??= load().then((module) => module.default as PipelineHook)))(event, trx)
  })

/** The module at `file` of the last config's folder that has one, such as auth/mailer.ts; `undefined` when none has it. */
export const lastModule = async (config: MergedConfig, file: ConventionFile) => {
  const load = config.sources.map(({ files }) => files.module(file)).findLast(Boolean)
  return load && (await load())
}

/** The default export of the last config folder's `file`; `undefined` when none has it. */
const lastDefault = async <T>(config: MergedConfig, file: ConventionFile) => (await lastModule(config, file))?.default as T | undefined

type Policy = NonNullable<AdminOptions['roles']> & Pick<ReturnType<typeof defineRoles>, 'teamOf'>

const rolesFrom = (module: Record<string, unknown> | undefined) => (module?.roles ?? module?.default) as Policy | undefined

/** The app's role policy, extended with role declarations from its enabled modules. */
export const projectRoles = async (config: MergedConfig): Promise<AdminOptions['roles']> => {
  const appSource = config.sources.findLast(({ files, module }) => !module && files.module('config/roles.ts'))
  const app = rolesFrom(await appSource?.files.module('config/roles.ts')?.())
  const policies = (await Promise.all(config.sources.filter((source) => source.module).map(async ({ files, label }) => ({
    policy: rolesFrom(await files.module('config/roles.ts')?.()), label,
  })))).filter(({ policy }) => policy !== undefined)
  if (!policies.length) return app
  if (app) policies.push({ policy: app, label: appSource!.label })
  const manual = policies.find(({ policy }) => !policy || !Object.hasOwn(policy, 'teamOf') || !policy.definitions)
  if (manual) throw new AppError(`${manual.label} must create its role policy with defineRoles in config/roles.ts to combine it with module roles`)
  const entries = policies.flatMap(({ policy, label }) =>
    Object.entries(policy!.definitions!).map(([name, value]) => ({ name, value: value as readonly RoleEntry[], label })))
  checkUnique('The role', entries, { strict: true })
  const resolvers = policies.flatMap(({ policy, label }) => policy?.teamOf ? [{ name: 'teamOf', value: policy.teamOf, label }] : [])
  checkUnique('The team resolver', resolvers)
  return defineRoles(Object.fromEntries(entries.map(({ name, value }) => [name, value])), { teamOf: resolvers[0]?.value })
}

/** The default export of every config folder's `file`, a list of tools, the extensions' first, each name once. */
const projectTools = async <Tool extends McpTool>(config: MergedConfig, file: ConventionFile, kind: string) => {
  const modules = await Promise.all(config.sources.flatMap(({ files, label }) => {
    const load = files.module(file)
    return load ? [load().then((module) => ({ module, label }))] : []
  }))
  const tools = modules.flatMap(({ module, label }) => (module.default as Tool[]).map((tool) => ({ tool, label })))
  checkUnique(kind, tools.map(({ tool, label }) => ({ name: tool.name, value: tool, label })))
  return { tools: tools.map(({ tool }) => tool), modules }
}

/** The dock assistant's own tools, of every config folder's assistant/tools.ts; none while the assistant is off. */
export const projectAssistantTools = async (config: MergedConfig) => (config.assistant === false ? [] : (await projectTools<AssistantTool>(config, 'assistant/tools.ts', 'The assistant tool')).tools)

/** The MCP endpoint's own tools, of every config folder's mcp/tools.ts; none without `auth.mcp` or with `mcpEndpoint: false`. */
const projectMcpTools = async (config: MergedConfig) => {
  if (!config.auth || !config.auth.mcp || config.mcpEndpoint === false) return
  const { tools, modules } = await projectTools<McpTool>(config, 'mcp/tools.ts', 'The MCP tool')
  const providers = modules.flatMap(({ module, label }) => {
    if (module.toolsFor === undefined) return []
    if (typeof module.toolsFor !== 'function') throw new AppError(`${label}'s mcp/tools.ts must export toolsFor as a function`)
    return [module.toolsFor as McpToolsFor]
  })
  if (tools.length || providers.length) return { tools, ...(providers.length > 0 && { [mcpToolProviders]: providers }) }
}

/**
 * The API's options, from the config's top-level keys, with what the conventions find: the roles, write hooks,
 * assistant and MCP tools, the audit queue of audit/queue.ts and the error hook of hooks/error.ts.
 */
export const projectOptions = async (config: MergedConfig): Promise<AdminOptions> => {
  const { url, apiPath, mcpEndpoint, runtimeUpdates, remoteResources, locale, apiKeys, supabaseApi, statementTimeoutMs, maxBatchOperations, scanGuard, defaultAccess, rowPermissions, errorReporting, linkSchemes, assistant, cors, maps } = config
  const settings = { apiKeys, supabaseApi, statementTimeoutMs, maxBatchOperations, scanGuard, defaultAccess, rowPermissions, errorReporting, linkSchemes, assistant, cors, maps, locale, origin: url, basePath: apiPath, mcp: mcpEndpoint, runtime: runtimeUpdates, sources: remoteResources }
  const [roles, tools, mcpTools, audit, onUnhandledError] = await Promise.all([
    projectRoles(config),
    projectAssistantTools(config),
    projectMcpTools(config),
    lastDefault<AuditQueue>(config, 'audit/queue.ts'),
    lastDefault<AdminOptions['onUnhandledError']>(config, 'hooks/error.ts'),
  ])
  const writeHooks = projectWriteHooks(config)
  const options = Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined)) as AdminOptions
  return {
    ...options,
    ...(roles && { roles }),
    ...(writeHooks.length > 0 && { writeHooks }),
    ...(tools.length > 0 && { assistant: { ...(options.assistant || {}), tools } }),
    ...(mcpTools && { mcp: { ...(options.mcp || {}), ...mcpTools } }),
    ...(audit && { audit }),
    ...(onUnhandledError && { onUnhandledError }),
  }
}

// A provider of `kind: 'custom'` is the default export of files/<name>.ts in a config's folder.
const customProvider = async (config: MergedConfig, name: string) => {
  const provider = await lastDefault<FileProvider>(config, `files/${name}.ts`)
  if (!provider) throw new AppError(`The file provider "${name}" is custom but no config's folder has files/${name}.ts: export the provider there, as its default export`)
  return provider
}

/** Where file fields keep their bytes: the providers made from their settings or found in files/<name>.ts. */
export const projectFiles = async (config: MergedConfig): Promise<FilesOptions | undefined> => {
  if (!config.files) return undefined
  const { providers, ...files } = config.files
  const made = providers && Object.fromEntries(await Promise.all(Object.entries(providers).map(async ([name, settings]) => [name, settings.kind === 'custom' ? await customProvider(config, name) : fileProviderOf(name, settings)] as const)))
  return { ...files, ...(made && { providers: made }) }
}

/** The webhooks options, with the owner roles of webhooks/owner-roles.ts when a config's folder has it. */
export const projectWebhooks = async (config: MergedConfig): Promise<WebhooksOptions | undefined> => {
  if (!config.webhooks) return undefined
  const ownerRoles = await lastDefault<WebhooksOptions['ownerRoles']>(config, 'webhooks/owner-roles.ts')
  return { ...config.webhooks, ...(ownerRoles && { ownerRoles }) }
}

// The plugins of `workflows.plugins`, by package name, then every config folder's workflows/plugins/<name>.ts, each its
// default export; the server refuses two of one name, naming both sources.
type Plugin = NonNullable<WorkflowsOptions['plugins']>[number]['plugin']

const workflowPlugins = async (config: MergedConfig, packages: readonly string[]) => {
  const project = config.sources.at(-1)!.files
  const fromPackages = await Promise.all(packages.map(async (name) => ({ plugin: (await project.package(name)).default as Plugin, source: name })))
  const fromFolders = await Promise.all(
    config.sources.flatMap(({ files, label }) => files.folder('workflows/plugins').map(async (file) => ({ plugin: (await files.module(file)!()).default as Plugin, source: `${file} of ${label}` }))),
  )
  return [...fromPackages, ...fromFolders]
}

/** The renderers of the app's documents: the default export of each package of `documents.renderers`, by package name. */
export const projectDocumentRenderers = async (config: MergedConfig): Promise<unknown[]> => {
  const project = config.sources.at(-1)!.files
  return Promise.all((config.documents?.renderers ?? []).map(async (name) => (await project.package(name)).default))
}

/** The workflows options, with the roles of workflows/saved-by-roles.ts when a config's folder has it, and the app's plugins. */
export const projectWorkflows = async (config: MergedConfig): Promise<WorkflowsOptions | undefined> => {
  if (!config.workflows) return undefined
  const { plugins: packages = [], ...options } = config.workflows
  const savedByRoles = await lastDefault<WorkflowsOptions['savedByRoles']>(config, 'workflows/saved-by-roles.ts')
  const plugins = await workflowPlugins(config, packages)
  return { ...options, ...(savedByRoles && { savedByRoles }), ...(plugins.length > 0 && { plugins }) }
}

/**
 * The notifications options, checked, with what the conventions find in notifications/: the device store of store.ts,
 * the history store of history-store.ts and the push senders of senders.ts, each its default export.
 */
export const projectNotifications = async (config: MergedConfig): Promise<NotificationsOptions | undefined> => {
  if (!config.notifications) return undefined
  const [store, historyStore, senders] = await Promise.all([
    lastDefault<DeviceStore>(config, 'notifications/store.ts'),
    lastDefault<HistoryStore>(config, 'notifications/history-store.ts'),
    lastDefault<PushSender[]>(config, 'notifications/senders.ts'),
  ])
  return checkNotificationsOptions({ ...config.notifications, ...(store && { store }), ...(historyStore && { historyStore }), ...(senders && { senders }) })
}

import { isResourceExtension, withLookups } from '@protobase/schema/internal'
import { AppError } from '@protobase/server'
import { configExports } from '@protobase/server/config-exports'
import type { Found } from '../config/merge-config'
import { extensionFields } from './extension-fields'
import { extensionViews } from './extension-views'
import { moduleKey } from './manifest'

type ResourceExports = Found & { exports: Record<string, unknown> }

const keys = new Set(['kind', 'resource', 'fields', 'fieldViews', 'actions', 'layout'])

/** Resolve named extensions in source order and replace their targets with ordinary builders. */
export const composeResourceExtensions = (sources: ResourceExports[]) => {
  const contributions = sources.flatMap(({ exports, ...source }) => {
    const seen = new Set<unknown>()
    return Object.entries(exports).flatMap(([name, value]) => {
      if (!isResourceExtension(value) || seen.has(value)) return []
      seen.add(value)
      return [{ name, value, source }]
    })
  })
  if (!contributions.length) return sources

  const declarations = sources.map(({ exports, ...source }) => ({ ...configExports(exports), ...source }))
  const resources = declarations.flatMap(({ resources, label, module }) =>
    [...new Set(resources)].map((source) => ({ source, model: source.toModel(), label, module })))
  const byName = new Map<string, typeof resources[number]>()
  for (const resource of resources) if (!byName.has(resource.model.name)) byName.set(resource.model.name, resource)
  const fields = extensionFields(resources)
  const allViews = new Map(declarations.flatMap(({ views, label }) => views.map((source) => [source, { source, model: source.toModel(), label }] as const)))
  const views = extensionViews([...allViews.values()])
  const issues: string[] = []
  const report = (label: string, problem: string) => issues.push(`  - ${label}: ${problem}`)

  for (const { name, value, source } of contributions) {
    const resource = value.resource
    const label = `${source.label}, extension "${name}" of "${resource}"`
    const problem = (message: string) => report(label, message)
    const target = byName.get(resource)
    const owner = target?.module && moduleKey(target.module.manifest)
    if (!target) {
      problem(`unknown resource "${resource}"; declare it or enable the module that provides it`)
      continue
    }
    const requirements = source.module?.manifest.requirements ?? []
    if (source.module && owner && owner !== moduleKey(source.module.manifest) &&
      !requirements.some(({ package: pkg, module }) => moduleKey({ package: pkg, id: module }) === owner)) {
      problem(`add "${owner}" to the module's requirements to extend its resource`)
    }
    for (const key of Object.keys(value)) if (!keys.has(key)) problem(`unknown option "${key}"; extensions only add fields, field hints, actions and layout items`)
    if (value.fields !== undefined) {
      if (!value.fields || typeof value.fields !== 'object' || Array.isArray(value.fields)) problem('fields must be an object of field builders')
      else for (const error of fields.add(target, value.fields, label, byName)) problem(error)
    }
    if (value.fieldViews !== undefined || value.actions !== undefined || value.layout !== undefined) views.add(value, target.model, label, problem)
  }

  const replacements = fields.build(report)
  const models = Object.fromEntries([...byName].map(([name, { source, model }]) => [name, withLookups(replacements.get(source)?.model ?? model)]))
  const pages = new Set(declarations.flatMap(({ pages }) => pages.map((page) => page.name)))
  const dialogs = declarations.flatMap(({ dialogs }) => dialogs.map((dialog) => dialog.toModel()))
  const functions = new Set(sources.flatMap(({ files }) => Object.keys(files.functions)))
  const effectiveViews = views.build(models, pages, dialogs, functions, report)

  if (issues.length) throw new AppError(`Resource extensions could not be composed:\n${issues.join('\n')}`)
  return sources.map(({ exports, ...source }) => ({
    ...source,
    exports: Object.fromEntries(Object.entries(exports).flatMap(([name, value]) =>
      isResourceExtension(value) ? [] : [[name, replacements.get(value)?.source ?? effectiveViews.get(value) ?? value]])),
  }))
}

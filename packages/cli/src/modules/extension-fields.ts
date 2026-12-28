import type { AnyField, FieldModel, FieldsInput, ResourceModel } from '@protobase/schema'
import { fieldModel, storedColumns, withLookups } from '@protobase/schema/internal'
import type { ResourceSource } from '@protobase/server'

export type DeclaredResource = { source: ResourceSource; model: ResourceModel; label: string }

type ExtensibleResource = ResourceSource & {
  withAddedFields(fields: FieldsInput): ResourceSource
  ignoredColumns(): string[]
}

const isExtensible = (source: ResourceSource): source is ExtensibleResource =>
  'withAddedFields' in source && typeof source.withAddedFields === 'function' &&
  'ignoredColumns' in source && typeof source.ignoredColumns === 'function'

const tableName = ({ table }: ResourceModel) => `${table.schema ?? 'public'}.${table.name}`

const conflicts = (used: ReadonlyMap<string, string>, names: readonly string[], kind: string) =>
  names.flatMap((name) => used.has(name) ? [`${kind} "${name}" is already declared by ${used.get(name)}; choose another ${kind.toLowerCase()} name`] : [])

const reserve = (used: Map<string, string>, names: readonly string[], label: string) => {
  for (const name of names) if (!used.has(name)) used.set(name, label)
}

/** The fields and columns already declared, including columns shared by distinct resources over the same table. */
export const extensionFields = (resources: readonly DeclaredResource[]) => {
  const tables = new Map<string, Map<string, string>>()
  const byResource = new Map<ResourceSource, { names: Map<string, string>; columns: Map<string, string>; additions: Map<string, { field: AnyField; model: FieldModel; label: string }> }>()
  for (const { source, model, label } of resources) {
    const table = tableName(model)
    const columns = tables.get(table) ?? new Map<string, string>()
    tables.set(table, columns)
    const names = new Map<string, string>()
    const declared = Object.keys(source.state.fields ?? {})
    reserve(names, [...declared, ...Object.keys(source.computedReveals ?? {})], label)
    for (const field of Object.values(withLookups(model).fields)) reserve(names, [field.name, ...field.aliases], label)
    for (const field of Object.values(model.fields)) reserve(columns, storedColumns(field), label)
    if (isExtensible(source)) reserve(columns, source.ignoredColumns(), label)
    if (!byResource.has(source)) byResource.set(source, { names, columns, additions: new Map() })
  }

  return {
    add(target: DeclaredResource, fields: Record<string, AnyField>, label: string) {
      const source = target.source
      if (!isExtensible(source)) return ['Fields can only be added to a resource declared with resource()']
      const { names, columns, additions } = byResource.get(source)!
      return Object.entries(fields).flatMap(([name, field]) => {
        if (!field?.meta || typeof field.schema?.safeParse !== 'function') return [`Field "${name}" must be built with f`]
        const model = fieldModel(name, field)
        if (model.lookup || model.rollup || model.formula !== undefined) return [`Field "${name}" must map to a column supplied by the contributor's SQL`]
        if (model.relation && !Array.isArray(model.relation.columns)) return [`Field "${name}" must name its relation columns as an array`]
        const aliases = [...new Set([name, ...model.aliases])]
        const stored = [...new Set(storedColumns(model))]
        const siblings = [...(model.file?.derive ?? []), model.file?.sizeField, model.file?.typeField]
        const problems = [
          ...conflicts(names, aliases, 'Field'),
          ...conflicts(columns, stored, 'Column'),
          ...siblings.flatMap((sibling) => sibling !== undefined && !Object.hasOwn(fields, sibling) ? [`file output "${sibling}" must be a field added by the same extension`] : []),
        ]
        if (problems.length === 0) {
          additions.set(name, { field, model, label })
          reserve(names, aliases, label)
          reserve(columns, stored, label)
        }
        return problems.map((problem) => `field "${name}": ${problem}`)
      })
    },
    checkRelations(models: Record<string, ResourceModel>, report: (label: string, problem: string) => void) {
      for (const { additions } of byResource.values()) {
        for (const [name, { model, label }] of additions) {
          const resource = model.relation?.resource
          if (resource !== undefined && !Object.hasOwn(models, resource)) report(label, `field "${name}": unknown resource "${resource}" in relation`)
        }
      }
    },
    build(report: (label: string, problem: string) => void) {
      const replacements = new Map<unknown, { source: ResourceSource; model: ResourceModel }>()
      for (const [source, { additions }] of byResource) {
        if (!additions.size || !isExtensible(source)) continue
        const effective = source.withAddedFields(Object.fromEntries([...additions].map(([name, { field }]) => [name, field])))
        try {
          replacements.set(source, { source: effective, model: effective.toModel() })
        } catch (error) {
          const labels = new Set([...additions.values()].map(({ label }) => label))
          report([...labels].join(' and '), error instanceof Error ? error.message : String(error))
        }
      }
      return replacements
    },
  }
}

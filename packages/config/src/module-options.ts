import { expectedOption, optionType, optionValues, unknownOption } from './option-messages'

/** A problem in a configured module, ready for the loader to report with its module name. */
export type ModuleOptionIssue = { option: string; message: string }

type SchemaIssue = {
  code: string
  path: readonly PropertyKey[]
  message: string
  expected?: string
  values?: readonly unknown[]
  keys?: readonly string[]
  errors?: readonly (readonly SchemaIssue[])[]
}

const optionName = (path: readonly PropertyKey[]) => path.map(String).join('.')

const allowedValues = (schema: Record<string, unknown>, path: readonly PropertyKey[]) => {
  let definition = schema
  for (const key of path) {
    if (typeof key === 'number') definition = (definition.items ?? {}) as Record<string, unknown>
    else definition = (definition.properties as Record<PropertyKey, Record<string, unknown>> | undefined)?.[key] ?? {}
  }
  if (Array.isArray(definition.enum)) return definition.enum
  if (Object.hasOwn(definition, 'const')) return [definition.const]
  const choices = definition.anyOf ?? definition.oneOf
  if (Array.isArray(choices) && choices.every((choice) => choice !== null && typeof choice === 'object' && Object.hasOwn(choice, 'const'))) {
    return choices.map((choice) => choice.const)
  }
  return []
}

const unionLiterals = (branches?: SchemaIssue['errors']) => {
  if (!branches?.length || branches.some((branch) => branch.length !== 1 || branch[0]?.path.length || !branch[0]?.values?.length)) return
  return [...new Set(branches.flatMap((branch) => branch[0]!.values!))]
}

const isSchema = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const schemaMaps = new Set(['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas'])
const schemaArrays = new Set(['anyOf', 'oneOf', 'prefixItems'])
const schemas = new Set(['additionalProperties', 'items', 'contains', 'propertyNames', 'not', 'if', 'then', 'else', 'unevaluatedItems', 'unevaluatedProperties'])

// Close named objects wherever they occur in the schema. A map's declared value schema still accepts arbitrary keys.
export const strictOptionSchema = (schema: Record<string, unknown>, module: string, close = true): Record<string, unknown> => {
  if (Array.isArray(schema.allOf)) throw new Error(`Module ${module} uses an intersection in its options schema. Declare the options in one object or use a union instead.`)
  const strict = (child: unknown, close = true) => isSchema(child) ? strictOptionSchema(child, module, close) : child
  const alternatives = schema.anyOf ?? schema.oneOf
  const mapped = Object.fromEntries(Object.entries(schema).map(([keyword, value]) => {
    if (schemaMaps.has(keyword) && isSchema(value)) {
      return [keyword, Object.fromEntries(Object.entries(value).map(([name, child]) => [name, strict(child)]))]
    }
    if (schemaArrays.has(keyword) && Array.isArray(value)) return [keyword, value.map((child) => strict(child, keyword === 'prefixItems'))]
    return [keyword, schemas.has(keyword) ? strict(value) : value]
  }))
  if (isSchema(schema.properties) && (schema.additionalProperties === undefined || schema.additionalProperties === true)) {
    if (close) mapped.additionalProperties = false
    else delete mapped.additionalProperties
  }
  // The validator accounts for keys belonging to a matching alternative, including records.
  if (Array.isArray(alternatives) && alternatives.some((child) => isSchema(child) && isSchema(child.properties))) {
    mapped.unevaluatedProperties = false
  }
  return mapped
}

export const describeModuleOptions = (schema: Record<string, unknown>, unknownKeys: readonly string[], issues: readonly SchemaIssue[], unmatched: readonly (readonly string[])[] = [], known: ReadonlyMap<string, readonly string[]> = new Map()): ModuleOptionIssue[] => {
  const unknown = new Set([
    ...issues.flatMap(({ path, keys }) => (keys ?? []).map((key) => optionName([...path, key]))),
    ...unknownKeys,
  ])
  const rejected = [...unknown].map((option) => ({
    option, message: unknownOption(option.split('.').at(-1)!, known.get(option) ?? [], 'the module'),
  }))
  for (const { code, expected, message, path, values, keys, errors } of issues) {
    if (keys) continue
    const option = optionName(path)
    const allowed = values ?? unionLiterals(errors) ?? allowedValues(schema, path)
    rejected.push({ option, message: allowed.length ? optionValues(allowed) : code === 'invalid_type' && expected ? expectedOption([optionType(expected)]) : message })
  }
  for (const path of unmatched) {
    if (issues.some((issue) => issue.path.length >= path.length && path.every((part, i) => part === String(issue.path[i])))) continue
    rejected.push({ option: optionName(path), message: 'The keys do not match an allowed option shape.' })
  }
  return rejected
}

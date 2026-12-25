/** A problem in a configured module, ready for the loader to report with its module name. */
export type ModuleOptionIssue = { option: string; message: string }

type SchemaIssue = {
  code: string
  path: readonly PropertyKey[]
  message: string
  expected?: string
  values?: readonly unknown[]
  keys?: readonly string[]
}

const optionName = (path: readonly PropertyKey[]) => path.map(String).join('.')

const oneOf = (values: readonly unknown[]) => `Choose ${values.map((value) => JSON.stringify(value)).join(' or ')}.`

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

const unknownOptions = (schema: Record<string, unknown>, given: unknown, path: PropertyKey[] = []): string[] => {
  if (given === null || typeof given !== 'object') return []
  if (Array.isArray(given)) {
    const items = schema.items
    if (!items || typeof items !== 'object') return []
    return given.flatMap((value, i) => unknownOptions(items as Record<string, unknown>, value, [...path, i]))
  }
  const properties = schema.properties as Record<string, Record<string, unknown>> | undefined
  if (!properties) return []
  return Object.entries(given).flatMap(([key, value]) => {
    const next = [...path, key]
    if (Object.hasOwn(properties, key)) return unknownOptions(properties[key]!, value, next)
    return schema.additionalProperties && typeof schema.additionalProperties === 'object'
      ? unknownOptions(schema.additionalProperties as Record<string, unknown>, value, next)
      : [optionName(next)]
  })
}

export const describeModuleOptions = (schema: Record<string, unknown>, given: unknown, issues: readonly SchemaIssue[]): ModuleOptionIssue[] => {
  // Some object schemas strip unknown keys from their input without reporting them.
  const unknown = new Set([
    ...issues.flatMap(({ path, keys }) => (keys ?? []).map((key) => optionName([...path, key]))),
    ...unknownOptions(schema, given),
  ])
  const rejected = [...unknown].map((option) => ({ option, message: 'Unknown option. Remove it or use an option declared by the module.' }))
  for (const { code, expected, message, path, values, keys } of issues) {
    if (keys) continue
    const option = optionName(path)
    const allowed = values ?? allowedValues(schema, path)
    rejected.push({ option, message: allowed.length ? oneOf(allowed) : code === 'invalid_type' && expected ? `Expected a value of type ${expected}.` : message })
  }
  return rejected
}

import { Ajv2020, type ErrorObject } from 'ajv/dist/2020.js'

const unknownKey = (error: ErrorObject) => {
  const prefix = error.instancePath.split('/').slice(1).map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'))
  return [...prefix, String(error.params.additionalProperty)].join('.')
}

const within = (value: string, parent: string) => value === parent || value.startsWith(`${parent}/`)

let validator: Ajv2020 | undefined

const schemas = new WeakMap<Record<string, unknown>, ReturnType<Ajv2020['compile']>>()

/** Validate the shape of the supplied options against the same schema the module publishes. */
export const unknownOptionKeys = (schema: Record<string, unknown>, input: unknown): string[] => {
  validator ??= new Ajv2020({ allErrors: true, strict: false, validateFormats: false, addUsedSchema: false, ownProperties: true })
  let validate = schemas.get(schema)
  if (!validate) {
    validate = validator.compile(schema)
    schemas.set(schema, validate)
  }
  if (validate(input)) return []
  const errors = validate.errors ?? []
  // If a union branch otherwise fits, suppress unknown-key diagnostics from its incompatible alternatives.
  const rejectedBranches: Array<{ schema: string; instance: string }> = []
  for (const union of errors.filter(({ keyword }) => keyword === 'anyOf' || keyword === 'oneOf')) {
    const prefix = `${union.schemaPath}/`
    const branches = new Map<string, ErrorObject[]>()
    for (const error of errors) {
      if (!error.schemaPath.startsWith(prefix) || !within(error.instancePath, union.instancePath)) continue
      const branch = error.schemaPath.slice(prefix.length).split('/')[0]!
      const key = `${prefix}${branch}/`
      branches.set(key, [...(branches.get(key) ?? []), error])
    }
    const compatible = [...branches].filter(([, faults]) => faults.every(({ keyword }) => keyword === 'additionalProperties'))
    if (compatible.length) {
      const accepted = new Set(compatible.map(([key]) => key))
      rejectedBranches.push(...[...branches.keys()].filter((key) => !accepted.has(key)).map((schema) => ({ schema, instance: union.instancePath })))
    }
  }
  return errors.filter(({ keyword, schemaPath, instancePath }) => keyword === 'additionalProperties'
    && !rejectedBranches.some(({ schema, instance }) => schemaPath.startsWith(schema) && within(instancePath, instance))).map(unknownKey)
}

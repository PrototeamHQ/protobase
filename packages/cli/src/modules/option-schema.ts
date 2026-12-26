import { Ajv2020, type ErrorObject } from 'ajv/dist/2020.js'
import { suggestOption } from '../config/option-suggestion'

const pathParts = (pointer: string) => pointer.split('/').slice(1).map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'))

const unknownKey = (error: ErrorObject) => String(error.params.additionalProperty ?? error.params.unevaluatedProperty)

const within = (value: string, parent: string) => value === parent || value.startsWith(`${parent}/`)

let validator: Ajv2020 | undefined

const schemas = new WeakMap<Record<string, unknown>, ReturnType<Ajv2020['compile']>>()

/** Validate the shape of the supplied options against the same schema the module publishes. */
export const unknownOptionKeys = (schema: Record<string, unknown>, input: unknown) => {
  validator ??= new Ajv2020({ allErrors: true, strict: false, validateFormats: false, addUsedSchema: false, ownProperties: true, verbose: true })
  let validate = schemas.get(schema)
  if (!validate) {
    validate = validator.compile(schema)
    schemas.set(schema, validate)
  }
  if (validate(input)) return { keys: [], unmatched: [] }
  const errors = validate.errors ?? []
  // Without a matching alternative the validator can name the union but cannot attribute individual keys.
  const unions = errors.filter(({ keyword }) => keyword === 'anyOf' || keyword === 'oneOf')
  const keys = new Set<string>()
  const suggestions = new Map<string, string>()
  const unmatched = new Set<string>()
  for (const error of errors) {
    const { keyword, schemaPath, instancePath } = error
    if (keyword !== 'additionalProperties' && keyword !== 'unevaluatedProperties') continue
    const union = unions.find((union) => within(instancePath, union.instancePath)
      && (schemaPath.startsWith(`${union.schemaPath}/`) || (keyword === 'unevaluatedProperties'
        && schemaPath === union.schemaPath.replace(/\/(?:anyOf|oneOf)$/, '/unevaluatedProperties'))))
    if (union) unmatched.add(union.instancePath)
    else {
      const key = unknownKey(error)
      const path = [...pathParts(instancePath), key].join('.')
      keys.add(path)
      const suggestion = suggestOption(key, Object.keys(error.parentSchema?.properties ?? {}))
      if (suggestion) suggestions.set(path, suggestion)
    }
  }
  return { keys: [...keys], unmatched: [...unmatched].map(pathParts), suggestions }
}

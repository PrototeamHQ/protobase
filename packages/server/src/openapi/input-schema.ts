import type { StandardSchema } from '../functions/validate'
import { zodOptions, type JsonSchema } from './schemas'

const target = 'draft-2020-12'

// A converter names its own document's root `#`; inside the OpenAPI document that root is the component.
const rebase = (value: unknown, root: string): unknown => {
  if (Array.isArray(value)) return value.map((item) => rebase(item, root))
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) =>
    [key, key === '$ref' && typeof item === 'string' && item.startsWith('#') ? `${root}${item.slice(1)}` : rebase(item, root)]))
}

/**
 * What `schema` takes, as the component `name` of the OpenAPI document, through its library's Standard JSON Schema
 * converter (https://standardschema.dev/json-schema). `undefined` when the library has none, or cannot convert this schema.
 */
export const inputSchema = (schema: StandardSchema, name: string): JsonSchema | undefined => {
  const { jsonSchema, vendor } = schema['~standard']
  if (!jsonSchema) return
  let converted: JsonSchema
  try {
    converted = jsonSchema.input({ target, ...(vendor === 'zod' && { libraryOptions: zodOptions }) })
  } catch {
    // The standard has a converter throw, with an error of its library's own, for what JSON Schema cannot say, such as
    // a custom check. The function still works, so it is documented without the schema.
    return
  }
  const { $schema: _, ...rest } = converted
  return rebase(rest, `#/components/schemas/${name}`) as JsonSchema
}

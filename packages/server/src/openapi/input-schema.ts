import type { StandardSchema } from '../functions/validate'
import { zodOptions, type JsonSchema } from './schemas'

const target = 'draft-2020-12'

// Keywords that hold schemas by a name of the app's own, and those that hold plain values, where a `$ref` is data.
const schemasByName = new Set(['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas'])
const plainValues = new Set(['const', 'enum', 'default', 'examples', 'example'])

// A converter names its own document's root `#`; inside the OpenAPI document that root is the component.
// A named anchor, such as `#node`, is no path from the root and is found by its name, so it stays.
const rebase = (schema: unknown, root: string): unknown => {
  if (Array.isArray(schema)) return schema.map((item) => rebase(item, root))
  if (typeof schema !== 'object' || schema === null) return schema
  return Object.fromEntries(Object.entries(schema).map(([keyword, value]) => {
    if (plainValues.has(keyword)) return [keyword, value]
    if (schemasByName.has(keyword)) return [keyword, Object.fromEntries(Object.entries(value).map(([name, item]) => [name, rebase(item, root)]))]
    if (keyword === '$ref' && typeof value === 'string' && (value === '#' || value.startsWith('#/'))) return [keyword, `${root}${value.slice(1)}`]
    return [keyword, rebase(value, root)]
  }))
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

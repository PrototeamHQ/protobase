import { fromJsonSchema } from '@modelcontextprotocol/server'
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/server/validators/ajv'
import type { McpTool } from '../assistant/tools'

type InputSchema = ReturnType<typeof fromJsonSchema<Record<string, unknown>>>

// Keep the last limit schemas, dropping the least recently used first.
const schemaMemo = <Key>(limit: number, compile: (key: Key) => InputSchema) => {
  const schemas = new Map<Key, InputSchema>()
  return (key: Key) => {
    const schema = schemas.get(key) ?? compile(key)
    schemas.delete(key)
    schemas.set(key, schema)
    if (schemas.size > limit) schemas.delete(schemas.keys().next().value!)
    return schema
  }
}

/** Fixed tools reuse their parameters object on every request. */
export const inputSchemaMemo = (limit: number) => schemaMemo(limit, (parameters: McpTool['parameters']) => fromJsonSchema<Record<string, unknown>>(parameters))

/**
 * Request tools can return fresh objects. Cache only the schema, detached from the provider's objects.
 * Each distinct schema gets its own validator so the SDK's permanent cache cannot retain it after eviction
 * or reuse another caller's validation rules for a matching $id.
 */
export const requestSchemaMemo = (limit: number) => {
  const schemaOf = schemaMemo(limit, (json: string) => fromJsonSchema<Record<string, unknown>>(JSON.parse(json), new AjvJsonSchemaValidator()))
  return (parameters: McpTool['parameters']) => schemaOf(JSON.stringify(parameters))
}

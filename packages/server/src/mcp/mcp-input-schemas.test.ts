import { describe, expect, it } from 'vitest'
import { inputSchemaMemo, requestSchemaMemo } from './mcp-input-schemas'

const parameters = () => ({ type: 'object' as const, properties: { text: { type: 'string' } } })

describe('inputSchemaMemo', () => {
  it('returns the same input schema for the same parameters object', () => {
    const inputSchemaOf = inputSchemaMemo(2)
    const first = parameters()
    expect(inputSchemaOf(first)).toBe(inputSchemaOf(first))
  })

  it('drops the oldest input schema once it holds more than its limit', () => {
    const inputSchemaOf = inputSchemaMemo(2)
    const [first, second, third] = [parameters(), parameters(), parameters()]
    const firstSchema = inputSchemaOf(first)
    const secondSchema = inputSchemaOf(second)
    inputSchemaOf(third)
    expect(inputSchemaOf(second)).toBe(secondSchema)
    expect(inputSchemaOf(first)).not.toBe(firstSchema)
  })

  it('keeps a recently used input schema over an older one', () => {
    const inputSchemaOf = inputSchemaMemo(2)
    const [first, second, third] = [parameters(), parameters(), parameters()]
    const firstSchema = inputSchemaOf(first)
    const secondSchema = inputSchemaOf(second)
    inputSchemaOf(first)
    inputSchemaOf(third)
    expect(inputSchemaOf(first)).toBe(firstSchema)
    expect(inputSchemaOf(second)).not.toBe(secondSchema)
  })
})

describe('requestSchemaMemo', () => {
  it('shares identical schema copies, detaches them from the original and bounds the cache', () => {
    const schemaOf = requestSchemaMemo(1)
    const original = parameters()
    const first = schemaOf(original)
    expect(schemaOf(parameters())).toBe(first)
    original.properties.text.type = 'number'
    expect(schemaOf(original)).not.toBe(first)
    expect(schemaOf(parameters())).not.toBe(first)
  })

  it('validates independently when two callers use the same schema id with different rules', async () => {
    const schemaOf = requestSchemaMemo(2)
    const schema = (id: number) => schemaOf({ $id: 'https://example.test/input', type: 'object', properties: { id: { const: id } } })
    const first = schema(1)['~standard'].validate
    const second = schema(2)['~standard'].validate
    expect((await second({ id: 1 })).issues).toHaveLength(1)
    expect(await second({ id: 2 })).toEqual({ value: { id: 2 } })
    expect(await first({ id: 1 })).toEqual({ value: { id: 1 } })
  })
})

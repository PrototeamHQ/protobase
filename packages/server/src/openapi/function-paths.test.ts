import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { defineFunction } from '../functions/define-function'
import type { StandardSchema } from '../functions/validate'
import { functionPaths } from './function-paths'

const handler = () => new Response('done')
const describeOne = (fn: ReturnType<typeof defineFunction>) => {
  const { paths, schemas } = functionPaths({ 'find-tasks': fn })
  return { path: paths['/functions/find-tasks']!, schemas }
}

describe('functionPaths', () => {
  it('lists a function without schemas at its address as a GET and a POST, with no input', () => {
    const { path, schemas } = describeOne(defineFunction(handler))
    expect(path.servers).toEqual([{ url: '.' }])
    expect(Object.keys(path)).toEqual(['servers', 'get', 'post'])
    expect(path.get).toMatchObject({ operationId: 'call_find-tasks_get' })
    expect(path.post).toMatchObject({ operationId: 'call_find-tasks_post' })
    expect(path.post).not.toHaveProperty('parameters')
    expect(path.post).not.toHaveProperty('requestBody')
    expect(Object.keys(path.post.responses)).toEqual(['401', '403', 'default'])
    expect(schemas).toEqual({})
  })

  it('asks no credentials for a public function, and the document\'s own for any other', () => {
    const open = describeOne(defineFunction({ public: true }, handler)).path.post
    expect(open.security).toEqual([])
    expect(Object.keys(open.responses)).toEqual(['default'])
    expect(describeOne(defineFunction({ roles: ['editor'] }, handler)).path.post).not.toHaveProperty('security')
  })

  it('lists each property of the query schema as a query parameter', () => {
    const query = z.object({
      page: z.coerce.number().int().positive().default(1).describe('Which page'),
      status: z.enum(['open', 'done']),
      tag: z.array(z.string()).optional(),
      due: z.coerce.date().optional(),
    })
    const { path } = describeOne(defineFunction({ query }, handler))
    expect(path.get!.parameters).toEqual([
      { name: 'page', in: 'query', description: 'Which page', schema: expect.objectContaining({ type: 'integer', default: 1, exclusiveMinimum: 0 }) },
      { name: 'status', in: 'query', required: true, schema: { type: 'string', enum: ['open', 'done'] } },
      { name: 'tag', in: 'query', description: 'Sent once, it reaches the function as a string, not a list of one.', schema: { type: 'array', items: { type: 'string' } } },
      { name: 'due', in: 'query', schema: {} },
    ])
    const refused = path.get!.responses[400]!
    expect(refused.description).toContain('invalid-query')
    expect(refused.description).not.toContain('invalid-body')
    expect(refused.content).toHaveProperty(['application/problem+json'])
  })

  it('takes a query schema without properties of its own as one exploded parameter', () => {
    const query = z.union([z.object({ id: z.string() }), z.object({ name: z.string() })])
    const { path, schemas } = describeOne(defineFunction({ query }, handler))
    expect(path.get!.parameters).toEqual([{ name: 'query', in: 'query', style: 'form', explode: true, schema: { $ref: '#/components/schemas/functions.find-tasks.query' } }])
    expect(schemas['functions.find-tasks.query']!.anyOf).toHaveLength(2)
  })

  it('lists a function with a body schema as a POST that requires it, as the schema takes it', () => {
    const body = z.object({ title: z.string().min(1), minutes: z.string().transform(Number), done: z.boolean().default(false) })
    const { path, schemas } = describeOne(defineFunction({ body }, handler))
    expect(Object.keys(path)).toEqual(['servers', 'post'])
    expect(path.post.requestBody).toEqual({ required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/functions.find-tasks.body' } } } })
    expect(schemas).toEqual({
      'functions.find-tasks.body': {
        type: 'object',
        required: ['title', 'minutes'],
        properties: { title: { type: 'string', minLength: 1 }, minutes: { type: 'string' }, done: { type: 'boolean', default: false } },
      },
    })
    expect(path.post.responses[400]!.description).toMatch(/malformed-json.*invalid-body/)
  })

  it('points the references of a recursive schema at its component', () => {
    const Task = z.object({ title: z.string(), get subtasks() { return z.array(Task) } })
    const root = '#/components/schemas/functions.find-tasks.body'
    const direct = describeOne(defineFunction({ body: Task }, handler)).schemas['functions.find-tasks.body']!
    expect(direct.properties.subtasks.items).toEqual({ $ref: root })
    const nested = describeOne(defineFunction({ body: z.object({ first: Task, second: Task }) }, handler)).schemas['functions.find-tasks.body']!
    const [definition] = Object.keys(nested.$defs)
    expect(nested.properties.first).toEqual({ $ref: `${root}/$defs/${definition}` })
    expect(nested.$defs[definition!].properties.subtasks.items).toEqual({ $ref: `${root}/$defs/${definition}` })
  })

  it('keeps a $ref that is data, and follows one under a property named like a keyword', () => {
    const data = { $ref: '#/task' }
    const Node = z.object({ get default() { return Node.optional() }, link: z.object({ $ref: z.string() }).default(data) })
    const { properties } = describeOne(defineFunction({ body: Node }, handler)).schemas['functions.find-tasks.body']!
    expect(properties.link.default).toEqual(data)
    expect(properties.link.properties.$ref).toEqual({ type: 'string' })
    expect(properties.default).toEqual({ $ref: '#/components/schemas/functions.find-tasks.body' })
  })

  it('keeps a reference to a named anchor', () => {
    const converted = { $defs: { node: { $anchor: 'node', type: 'string' } }, $ref: '#node' }
    const body: StandardSchema = { '~standard': { version: 1, vendor: 'other', validate: (value) => ({ value }), jsonSchema: { input: () => converted } } }
    expect(describeOne(defineFunction({ body }, handler)).schemas['functions.find-tasks.body']).toEqual(converted)
  })

  it('lists a function whose schemas have no JSON Schema without their details', () => {
    const validate = (value: unknown) => ({ value })
    const plain: StandardSchema = { '~standard': { version: 1, vendor: 'other', validate } }
    const refusing: StandardSchema = { '~standard': { version: 1, vendor: 'other', validate, jsonSchema: { input: () => { throw new Error('A custom check has no JSON Schema') } } } }
    for (const schema of [plain, refusing]) {
      const { path, schemas } = describeOne(defineFunction({ query: schema, body: schema }, handler))
      expect(path.post).not.toHaveProperty('parameters')
      expect(path.post.requestBody).toEqual({ required: true, content: { 'application/json': { schema: {} } } })
      expect(path.post.responses[400]!.description).toMatch(/invalid-query.*invalid-body/)
      expect(schemas).toEqual({})
    }
  })
})

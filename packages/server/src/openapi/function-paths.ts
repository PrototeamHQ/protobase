import type { ApiFunction } from '../functions/define-function'
import { problem } from './components'
import { inputSchema } from './input-schema'
import { auth, error } from './resource-paths'
import type { JsonSchema } from './schemas'

/** The tag of every function; a resource's tag is its name, which has no space. */
export const functionsTag = 'API functions'

// No resource's component has a dot in its name.
const componentName = (name: string, part: 'query' | 'body') => `functions.${name}.${part}`
const ref = (component: string) => ({ $ref: `#/components/schemas/${component}` })

// `readQuery` gives a parameter sent once as a string. Whether the schema takes that for a list, as one with a preprocess
// step does, its JSON Schema does not say, so a `minItems` would be wrong for some.
const sentOnce = 'Sent once, it reaches the function as a string, not a list of one.'

const parameterDescription = ({ type, description }: JsonSchema) =>
  [description, ...(type === 'array' ? [sentOnce] : [])].filter(Boolean).join('\n\n')

const queryParameters = (schema: JsonSchema, component: string) => {
  // A schema without properties of its own, such as a union: one parameter that stands for the whole query string.
  if (!schema.properties) return [{ name: 'query', in: 'query', style: 'form', explode: true, schema: ref(component) }]
  return Object.entries(schema.properties as Record<string, JsonSchema>).map(([name, property]) => ({
    name,
    in: 'query',
    ...(schema.required?.includes(name) && { required: true }),
    ...(parameterDescription(property) && { description: parameterDescription(property) }),
    schema: property,
  }))
}

const refusedInput = (query: boolean, body: boolean) => problem([
  ...(query ? ['`invalid-query`: the query parameters do not match'] : []),
  ...(body ? ['`malformed-json`: the body is not JSON', '`invalid-body`: the body does not match'] : []),
].join('; '))

const describeFunction = (name: string, { options, schemas = {} }: ApiFunction) => {
  const { query, body } = schemas
  const queryComponent = componentName(name, 'query')
  const bodyComponent = componentName(name, 'body')
  const querySchema = query && inputSchema(query, queryComponent)
  const bodySchema = body && inputSchema(body, bodyComponent)
  const operation = (method: 'get' | 'post') => ({
    operationId: `call_${name}_${method}`,
    tags: [functionsTag],
    summary: `Call ${name}`,
    description: 'A function of the app\'s own. It is called with any method, and decides itself what it answers.',
    ...(options.public && { security: [] }),
    ...(querySchema && { parameters: queryParameters(querySchema, queryComponent) }),
    ...(body && { requestBody: { required: true, content: { 'application/json': { schema: bodySchema ? ref(bodyComponent) : {} } } } }),
    responses: {
      ...((query || body) && { 400: refusedInput(Boolean(query), Boolean(body)) }),
      ...(!options.public && { ...auth, 403: error('Forbidden') }),
      default: { description: 'What the function answers' },
    },
  })
  return {
    // A GET carries no body, so a function that needs one is documented as a POST only.
    path: { servers: [{ url: '.' }], ...(!body && { get: operation('get') }), post: operation('post') },
    components: { ...(querySchema && { [queryComponent]: querySchema }), ...(bodySchema && { [bodyComponent]: bodySchema }) },
  }
}

/** The path of each function, at `/functions/<name>` beside the system endpoints, and the component schemas of their input. */
export const functionPaths = (functions: Record<string, ApiFunction>) => {
  const described = Object.entries(functions).map(([name, fn]) => ({ name, ...describeFunction(name, fn) }))
  return {
    paths: Object.fromEntries(described.map(({ name, path }) => [`/functions/${name}`, path])),
    schemas: Object.assign({}, ...described.map(({ components }) => components)) as Record<string, JsonSchema>,
  }
}

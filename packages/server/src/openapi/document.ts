import type { RequestAccess } from '../request-access'
import { batchSchemas, errorResponses, parameters, problemSchema, searchBody } from './components'
import { functionPaths, functionsTag } from './function-paths'
import { resourcePaths } from './resource-paths'
import { resourceSchemas } from './schemas'

// The document is served at `{systemPath}/openapi.json`, so its servers are relative to that: `v1` for the resources
// (`systemPath` is the parent of `basePath`) and `.` for the system endpoints. The same document is then right on every
// host and prefix the API is reached at, such as an API-only domain that serves `/api/*` at the root.
const resourcesServer = (basePath: string) => basePath.slice(basePath.lastIndexOf('/') + 1)
const systemServer = '.'

/** The title of the app's API reference and OpenAPI document, such as "Shop & Co API". */
export const apiTitle = (appName: string) => `${appName} API`

/**
 * The OpenAPI 3.1 document for one caller, generated from the resource models they may see and their zod record schemas.
 * `functions` describes the functions they may call.
 */
export const openApiDocument = (accesses: RequestAccess[], basePath: string, appName: string, nested: object = {}, functions = functionPaths({})) => ({
  openapi: '3.1.0',
  info: {
    title: apiTitle(appName),
    version: '1.0.0',
    description: 'Admin API for an existing Postgres database. Follows Google\'s API design conventions ([AIP](https://google.aip.dev)) and reports errors as RFC 9457 `application/problem+json`.',
  },
  servers: [{ url: resourcesServer(basePath) }],
  security: [{ bearer: [] }],
  tags: [...accesses.map(({ entry }) => ({ name: entry.name })), ...(Object.keys(functions.paths).length > 0 ? [{ name: functionsTag }] : [])],
  paths: {
    '/meta': {
      servers: [{ url: systemServer }],
      get: {
        operationId: 'get_meta',
        summary: 'Resource and view models',
        description: 'ETag from a content hash; send If-None-Match for a 304.',
        responses: { 200: { description: 'The models' }, 304: { description: 'Not modified' }, 401: { $ref: '#/components/responses/Unauthorized' } },
      },
    },
    '/meta/texts/{namespace}': {
      servers: [{ url: systemServer }],
      get: {
        operationId: 'get_meta_texts',
        summary: "One namespace of the app's texts",
        description: "Every message of the namespace in the reader's language, as `{ locale, messages }`, keyed `<ns>:<key>`, the default namespace's bare.",
        parameters: [{ name: 'namespace', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'The messages' }, 401: { $ref: '#/components/responses/Unauthorized' }, 404: { $ref: '#/components/responses/NotFound' } },
      },
    },
    [`/${resourcesServer(basePath)}:batchWrite`]: {
      servers: [{ url: systemServer }],
      post: {
        operationId: 'batch_write',
        summary: 'Write many records in one transaction',
        description: 'Ordered create, update, delete and reorder operations, at most 500, across resources. Each runs through the normal write pipeline (validation, access with row filters and record rules, tenant, ETags, hooks); the first failure rolls everything back and the problem names it in `operation` (its index), `op` and `resource`. A stale ETag is a 412 for the whole batch. `reorder` moves only the records that change, first out of the way (above the highest value in the column, or below the lowest when a check constraint refuses that), so a unique index such as (invoice_id, position) is never violated half way. `{ "$ref": name }` points at a record created earlier by `ref`.',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/BatchRequest' } } } },
        responses: {
          200: { description: 'Every result, in order', content: { 'application/json': { schema: { $ref: '#/components/schemas/BatchResponse' } } } },
          400: { $ref: '#/components/responses/BadRequest' }, 401: { $ref: '#/components/responses/Unauthorized' }, 403: { $ref: '#/components/responses/Forbidden' },
          404: { $ref: '#/components/responses/NotFound' }, 409: { $ref: '#/components/responses/Conflict' }, 412: { $ref: '#/components/responses/PreconditionFailed' }, 428: { $ref: '#/components/responses/PreconditionRequired' },
        },
      },
    },
    ...Object.assign({}, ...accesses.map(resourcePaths)),
    ...nested,
    ...functions.paths,
  },
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    parameters,
    responses: errorResponses,
    schemas: { Problem: problemSchema, SearchBody: searchBody, ...batchSchemas, ...Object.assign({}, ...accesses.map(resourceSchemas)), ...functions.schemas },
  },
})

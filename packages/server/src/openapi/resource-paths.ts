import { mapCellPixels, maxMapBuckets, maxMapZoom } from '@protobase/query'
import { pickView } from '@protobase/schema'
import type { Entry } from '../registry'
import { maxBatchReads } from '../aggregate-batch'
import { mapRecordsLimit, mapRecordsZoom } from '../map-service'
import { writableFields, type RequestAccess } from '../request-access'
import { pascal } from './naming'

export const param = (name: string) => ({ $ref: `#/components/parameters/${name}` })
export const error = (name: string) => ({ $ref: `#/components/responses/${name}` })
const json = (schema: object) => ({ 'application/json': { schema } })
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

export const listParameters = (entry: Entry) =>
  ['filter', 'orderBy', 'pageSize', 'pageToken', 'fields', 'labels', 'photos', 'photosOrderBy', 'count', 'can', 'limitPer', 'etag', 'estimate', ...(entry.model.softDelete ? ['showDeleted'] : [])].map(param)

const field = (description: string) => ({ name: 'field', in: 'query', required: true, description, schema: { type: 'string' } })

const query = (name: string, description: string, schema: object = { type: 'string' }, required = false) => ({ name, in: 'query', required, description, schema })

const record = (name: string, entry: Entry) => ({
  description: `The ${entry.name} record. The ETag header is its version.`,
  headers: { ETag: { schema: { type: 'string' } } },
  content: json(ref(name)),
})

const labels = {
  type: 'object',
  description: 'Only with `labels`: per relation, the names of the records it points at, by key',
  additionalProperties: { type: 'object', additionalProperties: { type: 'string' } },
}

const photos = {
  type: 'object',
  description: 'Only with `photos`: per record, by key, its first photos in their order, each as a file field returns it',
  additionalProperties: { type: 'array', items: { type: 'object' } },
}

export const page = (name: string, seek = false) => json({
  type: 'object',
  required: ['items', 'next_page_token'],
  properties: {
    items: { type: 'array', items: ref(name) },
    next_page_token: { type: 'string', description: 'Empty on the last page' },
    ...(seek && { prev_page_token: { type: 'string', description: 'Empty on the first page' } }),
    total_size_estimate: { type: 'integer', description: 'The planner\'s estimate; left out with estimate=false' },
    total_size: { type: 'integer', description: 'Only with count=exact, and when at most 10,000 records match' },
    labels,
    photos,
  },
})

const person = { type: 'object', required: ['id'], properties: { id: { type: 'string' }, name: { type: 'string' } } }
const comment = {
  type: 'object',
  required: ['id', 'created_at', 'body', 'author', 'mentions'],
  properties: { id: { type: 'string' }, created_at: { type: 'string', format: 'date-time' }, body: { type: 'string' }, author: person, mentions: { type: 'array', items: person } },
}

const bounds = { type: 'object', properties: { south: { type: 'number' }, west: { type: 'number' }, north: { type: 'number' }, east: { type: 'number' } } }

const mapResult = (name: string) => json({
  type: 'object',
  required: ['items', 'buckets', 'total_size'],
  properties: {
    items: { type: 'array', items: ref(name) },
    buckets: { type: 'array', items: { type: 'object', properties: { count: { type: 'integer' }, latitude: { type: 'number' }, longitude: { type: 'number' }, bounds } } },
    total_size: { type: 'integer', description: 'How many records match' },
    labels,
    photos,
  },
})

// The operation each documented method needs; methods the caller may not use are left out of their document.
const needs: Record<string, 'list' | 'read' | 'create' | 'update' | 'delete'> = {
  list: 'list', search: 'list', facets: 'list', batchAggregates: 'list', aggregate: 'list', series: 'list', histogram: 'list', map: 'list', seek: 'list',
  get: 'read', reveal: 'read', createFrom: 'read', create: 'create', update: 'update', updateFrom: 'update', undelete: 'update', generate: 'update', delete: 'delete',
}

const withoutDenied = (paths: Record<string, Record<string, any>>, access: RequestAccess) =>
  Object.fromEntries(
    Object.entries(paths).flatMap(([path, methods]) => {
      const allowed = Object.entries(methods).filter(([, operation]) => access.resolved.operations[needs[String(operation.operationId).split('_')[0]!]!])
      return allowed.length > 0 ? [[path, Object.fromEntries(allowed)]] : []
    }),
  )

export const auth = { 401: error('Unauthorized') }

/** The paths of one resource: AIP-132 list, AIP-131 get, AIP-133 create, AIP-134 update, AIP-135 delete, and the `:` helpers (AIP-136). */
export const resourcePaths = (access: RequestAccess) => {
  const { entry } = access
  const name = pascal(entry.name)
  const tag = [entry.name]
  const tenantNote = entry.model.tenant ? ' Rows of other tenants are never visible.' : ''
  const softNote = entry.model.softDelete ? ' Soft-deleted rows are hidden.' : ''
  const keyErrors = { 400: error('BadRequest'), ...auth, 404: error('NotFound') }
  // A computed reveal's own read rule is checked when it is revealed; its name is listed for every reader.
  const sensitive = [...Object.values(access.readable.fields).filter((field) => field.sensitive).map((field) => field.name), ...Object.keys(entry.source.computedReveals ?? {})]
  const viewActions = pickView(access.deps.views, access.session.user.roles, entry.name)?.actions ?? []
  const aiActions = viewActions.filter((action) => action.run?.kind === 'ai').map((action) => action.name)
  const createActions = viewActions.filter((action) => action.run?.kind === 'create').map((action) => action.name)
  const updateActions = viewActions.filter((action) => action.run?.kind === 'update').map((action) => action.name)

  const paths = {
    [`/${entry.name}`]: {
      get: {
        operationId: `list_${entry.name}`,
        tags: tag,
        summary: `List ${entry.name}`,
        description: `Keyset paginated list.${tenantNote}${softNote}`,
        parameters: listParameters(entry),
        responses: { 200: { description: 'A page', content: page(name) }, 400: error('BadRequest'), ...auth },
      },
      post: {
        operationId: `create_${entry.name}`,
        tags: tag,
        summary: `Create a ${entry.name} record`,
        parameters: [param('prefer')],
        requestBody: { required: true, content: json(ref(`${name}Create`)) },
        responses: {
          201: { description: 'Created; Location and ETag headers', content: json(ref(name)) },
          400: error('BadRequest'), ...auth, 403: error('Forbidden'), 409: error('Conflict'),
        },
      },
    },
    [`/${entry.name}:search`]: {
      post: {
        operationId: `search_${entry.name}`,
        tags: tag,
        summary: `List ${entry.name} with a JSON body`,
        requestBody: { required: true, content: json({ $ref: '#/components/schemas/SearchBody' }) },
        responses: { 200: { description: 'A page', content: page(name) }, 400: error('BadRequest'), ...auth },
      },
    },
    [`/${entry.name}/{key}`]: {
      get: {
        operationId: `get_${entry.name}`,
        tags: tag,
        summary: `Get a ${entry.name} record`,
        parameters: [param('key'), param('fields'), ...(entry.model.softDelete ? [param('showDeleted')] : [])],
        responses: { 200: record(name, entry), ...keyErrors },
      },
      patch: {
        operationId: `update_${entry.name}`,
        tags: tag,
        summary: `Update a ${entry.name} record`,
        description: 'Only the fields in the body change. Needs If-Match; a stale ETag is a 412.',
        parameters: [param('key'), param('ifMatch'), param('prefer')],
        requestBody: { required: true, content: json(ref(`${name}Update`)) },
        responses: {
          200: record(name, entry), 204: { description: 'With Prefer: return=minimal' },
          ...keyErrors, 403: error('Forbidden'), 409: error('Conflict'), 412: error('PreconditionFailed'), 428: error('PreconditionRequired'),
        },
      },
      delete: {
        operationId: `delete_${entry.name}`,
        tags: tag,
        summary: `Delete a ${entry.name} record`,
        description: entry.model.softDelete ? 'Soft delete: the record is hidden and can be restored.' : 'Removes the row.',
        parameters: [param('key'), param('ifMatchOptional'), param('prefer')],
        responses: { 204: { description: 'Deleted' }, ...keyErrors, 403: error('Forbidden'), 409: error('Conflict'), 412: error('PreconditionFailed') },
      },
    },
    ...(entry.model.softDelete && {
      [`/${entry.name}/{key}:undelete`]: {
        post: {
          operationId: `undelete_${entry.name}`,
          tags: tag,
          summary: `Restore a deleted ${entry.name} record`,
          description: '[AIP-164](https://google.aip.dev/164): restores a deleted record. A record that is not deleted is a 409.',
          parameters: [param('key'), param('ifMatchOptional'), param('prefer')],
          responses: { 200: record(name, entry), 204: { description: 'With Prefer: return=minimal' }, ...keyErrors, 403: error('Forbidden'), 409: error('Conflict'), 412: error('PreconditionFailed') },
        },
      },
    }),
    ...(sensitive.length > 0 && {
      [`/${entry.name}/{key}:reveal`]: {
        post: {
          operationId: `reveal_${entry.name}`,
          tags: tag,
          summary: `Reveal a sensitive field of a ${entry.name} record`,
          description: 'A sensitive field never comes with the record. This returns its value for one record, or makes the value of a computed reveal, with the same access as a get, and publishes an audit event first. A field that needs a recent strong sign-in is a 403 `strong-sign-in-required` until the caller confirms it\'s them with a passkey or a second step.',
          parameters: [param('key')],
          requestBody: { required: true, content: json({ type: 'object', required: ['field'], properties: { field: { type: 'string', enum: sensitive } }, additionalProperties: false }) },
          responses: { 200: { description: 'The value; never cached', content: json({ type: 'object', required: ['field', 'value'], properties: { field: { type: 'string' }, value: {} } }) }, ...keyErrors, 403: error('Forbidden') },
        },
      },
    }),
    ...(aiActions.length > 0 && {
      [`/${entry.name}/{key}:generate`]: {
        post: {
          operationId: `generate_${entry.name}`,
          tags: tag,
          summary: `Run an AI action on a ${entry.name} record`,
          description: 'The model writes the action\'s field from its prompt, as the caller, who must be signed in, may read the fields the prompt names and may update the field. An edit made while the model answers is a 412; empty inputs or an empty answer are a 422, and nothing is written.',
          parameters: [param('key')],
          requestBody: { required: true, content: json({ type: 'object', required: ['action'], properties: { action: { type: 'string', enum: aiActions } }, additionalProperties: false }) },
          responses: { 200: record(name, entry), ...keyErrors, 403: error('Forbidden'), 412: error('PreconditionFailed') },
        },
      },
    }),
    ...(createActions.length > 0 && {
      [`/${entry.name}/{key}:create`]: {
        post: {
          operationId: `createFrom_${entry.name}`,
          tags: tag,
          summary: `Run a create action on a ${entry.name} record`,
          description: 'Creates a record of the action\'s resource as the caller, its values filled from this record and the answers to the action\'s inputs, through that resource\'s create rules. The caller must be able to read the fields the values name; a record the action\'s condition does not hold for is a 409.',
          parameters: [param('key')],
          requestBody: { required: true, content: json({ type: 'object', required: ['action'], properties: { action: { type: 'string', enum: createActions }, inputs: { type: 'object', description: 'The answers to the action\'s inputs, by name' } }, additionalProperties: false }) },
          responses: { 201: { description: 'The record it created; Location and ETag headers', content: json({ type: 'object' }) }, ...keyErrors, 403: error('Forbidden'), 409: error('Conflict') },
        },
      },
    }),
    ...(updateActions.length > 0 && {
      [`/${entry.name}/{key}:update`]: {
        post: {
          operationId: `updateFrom_${entry.name}`,
          tags: tag,
          summary: `Run an update action on a ${entry.name} record`,
          description: 'Writes the action\'s values as the caller, through the record\'s update rules: an input\'s answer where a value names it, and the moment it runs where a value is {{@now}}. A record the action\'s condition does not hold for is a 409.',
          parameters: [param('key'), param('ifMatch')],
          requestBody: { required: true, content: json({ type: 'object', required: ['action'], properties: { action: { type: 'string', enum: updateActions }, inputs: { type: 'object', description: 'The answers to the action\'s inputs, by name' } }, additionalProperties: false }) },
          responses: { 200: record(name, entry), ...keyErrors, 403: error('Forbidden'), 409: error('Conflict'), 412: error('PreconditionFailed') },
        },
      },
    }),
    ...(entry.model.history && {
      [`/${entry.name}/{key}:history`]: {
        get: {
          operationId: `history_${entry.name}`,
          tags: tag,
          summary: `The changes of a ${entry.name} record`,
          description: 'Newest first, with the same access as a get, a deleted record included. Each change carries only the fields the caller may read, never a sensitive value; an update of only other fields is left out.',
          parameters: [param('key'), query('page_size', 'Changes per page, at most 100 (default 20)', { type: 'integer' }), query('page_token', 'The next_page_token of the previous page'), query('transaction', 'Only the change this transaction made')],
          responses: {
            200: {
              description: 'A page of changes',
              content: json({
                type: 'object',
                required: ['items', 'next_page_token'],
                properties: {
                  items: {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: ['id', 'at', 'operation', 'changed', 'actor', 'database_role'],
                      properties: {
                        id: { type: 'string' },
                        at: { type: 'string', format: 'date-time' },
                        operation: { type: 'string', enum: ['create', 'update', 'delete', 'undelete'] },
                        changed: { type: 'array', items: { type: 'string' } },
                        before: { type: 'object' },
                        after: { type: 'object' },
                        actor: { type: ['object', 'null'], properties: { id: { type: 'string' }, name: { type: 'string' } } },
                        database_role: { type: ['string', 'null'] },
                      },
                    },
                  },
                  next_page_token: { type: 'string', description: 'Empty on the last page' },
                },
              }),
            },
            ...keyErrors,
          },
        },
      },
    }),
    ...(entry.model.comments && {
      [`/${entry.name}/{key}:comments`]: {
        get: {
          operationId: `comments_${entry.name}`,
          tags: tag,
          summary: `The comments on a ${entry.name} record`,
          description: 'Newest first, with the same access as a get, a deleted record included.',
          parameters: [param('key'), query('page_size', 'Comments per page, at most 100 (default 20)', { type: 'integer' }), query('page_token', 'The next_page_token of the previous page')],
          responses: {
            200: { description: 'A page of comments', content: json({ type: 'object', required: ['items', 'next_page_token'], properties: { items: { type: 'array', items: comment }, next_page_token: { type: 'string', description: 'Empty on the last page' } } }) },
            ...keyErrors,
          },
        },
        post: {
          operationId: `comment_${entry.name}`,
          tags: tag,
          summary: `Comment on a ${entry.name} record`,
          description: 'For a signed-in caller who may read the record, not deleted. Each mentioned user must be able to read the record too, and is emailed a link to it.',
          parameters: [param('key')],
          requestBody: { required: true, content: json({ type: 'object', required: ['body'], properties: { body: { type: 'string', maxLength: 10_000 }, mentions: { type: 'array', items: { type: 'string' }, maxItems: 20, description: 'The user ids it mentions' } }, additionalProperties: false }) },
          responses: { 201: { description: 'The comment', content: json(comment) }, ...keyErrors, 403: error('Forbidden') },
        },
      },
      [`/${entry.name}/{key}:mentionable`]: {
        get: {
          operationId: `mentionable_${entry.name}`,
          tags: tag,
          summary: `The users a comment on a ${entry.name} record may mention`,
          description: 'At most 8, by name: users whose name contains q who may read the record, without the caller.',
          parameters: [param('key'), query('q', 'Part of the name')],
          responses: {
            200: { description: 'The users', content: json({ type: 'object', required: ['items'], properties: { items: { type: 'array', items: person } } }) },
            ...keyErrors,
            403: error('Forbidden'),
          },
        },
      },
    }),
    [`/${entry.name}:facets`]: {
      get: {
        operationId: `facets_${entry.name}`,
        tags: tag,
        summary: `Value counts of a ${entry.name} field`,
        description: 'Applies the filter except its own terms on the field.',
        parameters: [
          field('A filterable field'), param('filter'), query('limit', 'Most values to return', { type: 'integer' }),
          query('label', 'For a relation to a single-key resource: the field of that resource whose value each facet carries as `label`, as a list\'s `labels` names records'),
        ],
        responses: {
          200: { description: 'Counts, most frequent first', content: json({ type: 'object', properties: { field: { type: 'string' }, facets: { type: 'array', items: { type: 'object', properties: { value: {}, count: { type: 'integer' }, label: { type: 'string', description: 'Only with `label`, for a record the caller may name' } } } } } }) },
          400: error('BadRequest'), ...auth,
        },
      },
    },
    [`/${entry.name}:batchAggregates`]: {
      post: {
        operationId: `batchAggregates_${entry.name}`,
        tags: tag,
        summary: `Several facet, histogram and series reads of ${entry.name} in one request`,
        description: `Each read takes the parameters of its own method and is answered as that method answers it, in request order; at most ${maxBatchReads} of each kind. Reads that filter the same rows share their scans of the table: one for the bounds of every histogram, and one per four facets, histograms of several buckets and series.`,
        requestBody: {
          required: true,
          content: json({
            type: 'object',
            properties: {
              facets: { type: 'array', description: 'As `:facets`', items: { type: 'object', required: ['field'], properties: { field: { type: 'string' }, filter: { type: 'string' }, limit: { type: 'integer' }, label: { type: 'string' } } } },
              histograms: { type: 'array', description: 'As `:histogram`', items: { type: 'object', required: ['field'], properties: { field: { type: 'string' }, filter: { type: 'string' }, buckets: { type: 'integer' } } } },
              series: { type: 'array', description: 'As `:series`', items: { type: 'object', required: ['field'], properties: { field: { type: 'string' }, filter: { type: 'string' }, range: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, granularity: { type: 'string' }, time_zone: { type: 'string' } } } },
            },
          }),
        },
        responses: {
          200: { description: 'The answers by kind, each as its own method\'s', content: json({ type: 'object', properties: { facets: { type: 'array', items: {} }, histograms: { type: 'array', items: {} }, series: { type: 'array', items: {} } } }) },
          400: error('BadRequest'), ...auth,
        },
      },
    },
    [`/${entry.name}:aggregate`]: {
      get: {
        operationId: `aggregate_${entry.name}`,
        tags: tag,
        summary: `Totals per group of ${entry.name} records`,
        description: 'Groups the records the filter finds, its own terms on `group_by` included, by the value of a field, or by the minute, 5 or 15 minutes, hour, day, week, month or year of a date or timestamp field with the empty ones included. Each group has its count and, with `sum`, `average` or `maximum`, that of a numeric field, `null` when no record of the group has a value. Value groups come largest first. An index must serve the grouped field. A date group can be split: see `split_by`.',
        parameters: [
          query('group_by', 'A filterable field', { type: 'string' }, true), param('filter'),
          query('sum', 'A numeric field to add up per group'), query('average', 'A numeric field to average per group, instead of `sum`'),
          query('maximum', 'A numeric field whose largest value per group it returns, instead of `sum`'),
          query('limit', 'Most value groups to return, default 100, at most 1000', { type: 'integer' }),
          query('label', 'For a relation to a single-key resource: the field of that resource whose value each group carries as `label`'),
          query('granularity', 'For a date group_by: the bucket, default day', { type: 'string', enum: ['minute', '5_minutes', '15_minutes', 'hour', 'day', 'week', 'month', 'year'] }),
          query('range', 'For a date group_by: the relative range ending now (default 30d); `all` starts at the earliest row', { type: 'string', enum: ['1h', '24h', '7d', '30d', '90d', '1y', 'all'] }),
          query('from', 'For a date group_by: the explicit start (ISO 8601); with `to`, replaces range'), query('to', 'For a date group_by: the exclusive end (ISO 8601), default now'),
          query('time_zone', 'For a date group_by: the IANA time zone of the buckets, default UTC'),
          query('split_by', 'For a date group_by: a filterable field of values that splits each bucket into parts; an index must serve it'),
          query('split_limit', 'For a date group_by: how many values of `split_by` to keep, the largest over the range (by the sum, else by count), default 8, at most 100', { type: 'integer' }),
          query('split_label', 'For a date group_by with a relation `split_by`: the field of the related resource whose value each split carries as `label`'),
          query('limit_per', 'For a values group_by: `<field>:<n>`, such as `task_id:3`, groups by that field too and keeps the first n groups (1 to 500) per value of it, each carrying the value as `per`, by `per`; `limit` caps them all. An index must serve the field.'),
        ],
        responses: {
          200: {
            description: 'The groups; a date group\'s `value` is its bucket in local ISO time',
            content: json({
              type: 'object',
              properties: {
                group_by: { type: 'string' },
                granularity: { type: 'string' },
                time_zone: { type: 'string' },
                split_by: { type: 'string', description: 'Only with `split_by`' },
                splits: { type: 'array', description: 'Only with `split_by`: the kept values, largest first', items: { type: 'object', properties: { value: {}, label: { type: 'string' } } } },
                groups: { type: 'array', items: { type: 'object', properties: { per: { description: 'Only with `limit_per`: the value of its field the group belongs to' }, value: {}, label: { type: 'string' }, count: { type: 'integer' }, sum: { type: ['number', 'null'] }, average: { type: ['number', 'null'] }, maximum: { type: ['number', 'null'] }, splits: { type: 'array', description: 'Only with `split_by`: the kept values that have rows in the group, in rank order', items: { type: 'object', properties: { value: {}, count: { type: 'integer' }, sum: { type: ['number', 'null'] }, average: { type: ['number', 'null'] }, maximum: { type: ['number', 'null'] } } } } } } },
              },
            }),
          },
          400: error('BadRequest'), ...auth,
        },
      },
    },
    [`/${entry.name}:series`]: {
      get: {
        operationId: `series_${entry.name}`,
        tags: tag,
        summary: `Counts per time bucket of a ${entry.name} date field`,
        parameters: [
          field('A filterable date or timestamp field'), param('filter'),
          query('range', 'Relative range ending now (default 30d); `all` starts at the earliest row', { type: 'string', enum: ['1h', '24h', '7d', '30d', '90d', '1y', 'all'] }),
          query('from', 'Explicit start (ISO 8601); with `to`, replaces range'), query('to', 'Exclusive end (ISO 8601), default now'),
          query('granularity', 'Default day', { type: 'string', enum: ['minute', '5_minutes', '15_minutes', 'hour', 'day', 'week', 'month'] }),
          query('time_zone', 'IANA time zone for the buckets, default UTC'),
        ],
        responses: {
          200: { description: 'Buckets in local ISO time, empty ones included', content: json({ type: 'object', properties: { field: { type: 'string' }, granularity: { type: 'string' }, time_zone: { type: 'string' }, points: { type: 'array', items: { type: 'object', properties: { bucket: { type: 'string' }, count: { type: 'integer' } } } } } }) },
          400: error('BadRequest'), ...auth,
        },
      },
    },
    [`/${entry.name}:histogram`]: {
      get: {
        operationId: `histogram_${entry.name}`,
        tags: tag,
        summary: `Equal-width buckets of a numeric ${entry.name} field`,
        parameters: [field('A filterable numeric field'), param('filter'), query('buckets', 'Default 20, at most 200', { type: 'integer' })],
        responses: {
          200: { description: 'Buckets between the filtered minimum and maximum', content: json({ type: 'object', properties: { field: { type: 'string' }, min: { type: ['number', 'null'] }, max: { type: ['number', 'null'] }, buckets: { type: 'array', items: { type: 'object', properties: { from: { type: 'number' }, to: { type: 'number' }, count: { type: 'integer' } } } } } }) },
          400: error('BadRequest'), ...auth,
        },
      },
    },
    [`/${entry.name}:map`]: {
      get: {
        operationId: `map_${entry.name}`,
        tags: tag,
        summary: `${entry.name} records on a map, or buckets of them`,
        description: `Put the map's bounding box in the filter, such as \`lat >= 51.9 AND lat <= 52.1 AND lng >= 4.2 AND lng <= 4.5\`. When up to ${mapRecordsLimit} records match, or from zoom ${mapRecordsZoom} on, \`items\` holds them (at most ${mapRecordsLimit}) as a list returns them and \`buckets\` is empty; otherwise \`buckets\` counts them per cell of a Web Mercator grid about ${mapCellPixels} pixels across at the zoom (the fullest ${maxMapBuckets}) and \`items\` is empty. Records without a position are in no bucket.`,
        parameters: [
          query('latitude', 'A filterable number field holding the latitude in decimal degrees', { type: 'string' }, true),
          query('longitude', 'A filterable number field holding the longitude in decimal degrees', { type: 'string' }, true),
          query('zoom', 'The map\'s zoom, as MapLibre counts it', { type: 'integer', minimum: 0, maximum: maxMapZoom }, true),
          param('filter'), param('orderBy'), param('fields'), param('labels'), param('photos'), param('photosOrderBy'),
        ],
        responses: {
          200: { description: 'The records or the buckets, and how many records match', content: mapResult(name) },
          400: error('BadRequest'), ...auth,
        },
      },
    },
    [`/${entry.name}:seek`]: {
      get: {
        operationId: `seek_${entry.name}`,
        tags: tag,
        summary: `A page of ${entry.name} at a row position`,
        description: 'For scrollbar jumps: resolves a 0-based row position, within the rows the caller can see and in the given order, to a page of rows, with no OFFSET. The estimate behind it is scaled to the caller\'s own rows; no column statistics or boundary values are returned, only the page and its tokens.',
        parameters: [
          query('position', '0-based row position to jump to', { type: 'integer', minimum: 0 }, true),
          param('orderBy'), param('filter'), param('pageSize'), param('fields'), param('labels'), param('photos'), param('photosOrderBy'), param('count'), param('etag'), param('estimate'),
        ],
        responses: {
          200: { description: 'The page at that position; continue from either token', content: page(name, true) },
          400: error('BadRequest'), ...auth,
        },
      },
    },
  }
  return { ...withoutDenied(paths, access), ...uploadPath(access) }
}

// For callers who may write a file field, on create or update.
const uploadPath = (access: RequestAccess) => {
  const { entry } = access
  const writable = new Set([...writableFields(access, 'create'), ...writableFields(access, 'update')])
  const fields = Object.values(access.readable.fields).filter((model) => model.file && writable.has(model.name)).map((model) => model.name)
  if (fields.length === 0) return {}
  const binary = { type: 'string', format: 'binary' }
  return {
    [`/${entry.name}:upload`]: {
      post: {
        operationId: `upload_${entry.name}`,
        tags: [entry.name],
        summary: `Upload a file for a ${entry.name} field`,
        description: 'Streams one file: the raw body with `name`, or `multipart/form-data` with one file part. Its type is detected from the content, corrected when the name or header says otherwise, and checked against the field\'s allowed types. The answer\'s `value` is a ticket: send it as the field\'s value in a create, update or batch write within 24 hours.',
        parameters: [{ ...field('The file field'), schema: { type: 'string', enum: fields } }, query('name', 'The file name, for a raw body')],
        requestBody: { required: true, content: { 'application/octet-stream': { schema: binary }, 'multipart/form-data': { schema: { type: 'object', properties: { file: binary } } } } },
        responses: {
          201: {
            description: 'Stored; use `value` in a write',
            content: json({
              type: 'object',
              required: ['value', 'file', 'derived'],
              properties: {
                value: { type: 'string' },
                file: { type: 'object', properties: { name: { type: 'string' }, type: { type: 'string' }, size: { type: 'integer' } } },
                derived: { type: 'object', description: 'Values the field\'s processors computed for its derived fields' },
                corrected: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } } },
              },
            }),
          },
          400: error('BadRequest'), ...auth, 403: error('Forbidden'),
          413: { description: 'Larger than the field allows' },
          415: { description: 'A type the field does not allow' },
        },
      },
    },
  }
}

import type { RequestAccess } from '../request-access'
import { auth, error, param } from './resource-paths'

const nullable = (type: string, more = {}) => ({ type: [type, 'null'], ...more })

const recordSync = {
  type: 'object',
  required: ['source', 'held', 'in_source', 'items'],
  properties: {
    source: { type: 'string', description: 'The system, by its name in the config' },
    held: { type: 'boolean', description: 'The changes wait until the system works again' },
    in_source: { type: 'boolean', description: 'The system has the record' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['field', 'state', 'refusal', 'reason', 'ignored', 'old_value', 'new_value', 'source_value', 'changed_by', 'changed_at', 'source_by', 'source_at'],
        properties: {
          field: { type: 'string' },
          state: { type: 'string', enum: ['waiting', 'sending', 'conflict', 'failed'] },
          refusal: nullable('string', { enum: ['invalid', 'forbidden', 'gone', 'failing', null] }),
          reason: nullable('string', { description: 'What the system said of a change it did not take' }),
          ignored: { type: 'boolean', description: 'Whoever made the change hid what waits for them' },
          old_value: { description: 'The value the change was made from' },
          new_value: { description: 'The value here' },
          source_value: { description: 'The value there' },
          changed_by: { type: ['object', 'null'], properties: { id: { type: 'string' }, name: { type: 'string' } } },
          changed_at: { type: 'string', format: 'date-time' },
          source_by: nullable('string', { description: 'Who changed the record last there' }),
          source_at: nullable('string', { format: 'date-time', description: 'When the record was last changed there' }),
        },
      },
    },
  },
}

const answer = { 200: { description: 'The changes', content: { 'application/json': { schema: recordSync } } }, 400: error('BadRequest'), ...auth, 404: error('NotFound') }

/** The paths of a resource with a sync: the changes of a record its source does not have yet, and settling those that wait for a person. */
export const syncPaths = ({ entry: { name, model } }: RequestAccess) =>
  model.sync && {
    [`/${name}/{key}:sync`]: {
      get: {
        operationId: `sync_${name}`,
        tags: [name],
        summary: `The changes of a ${name} record that ${model.sync.label} does not have yet`,
        description: 'By field, with the same access as a get, of the fields the caller may read.',
        parameters: [param('key')],
        responses: answer,
      },
    },
    [`/${name}/{key}:settle`]: {
      post: {
        operationId: `settle_${name}`,
        tags: [name],
        summary: `Settle the changes of a ${name} record that wait for a person`,
        description: `For fields the caller may change. \`ours\` sends the value here again, over what ${model.sync.label} has, and \`theirs\` takes that value here. \`ignore\` only hides a field's change from the caller who made it.`,
        parameters: [param('key')],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { keep: { type: 'object', additionalProperties: { type: 'string', enum: ['ours', 'theirs'] } }, ignore: { type: 'array', items: { type: 'string' } } }, additionalProperties: false } } } },
        responses: { ...answer, 403: error('Forbidden') },
      },
    },
  }

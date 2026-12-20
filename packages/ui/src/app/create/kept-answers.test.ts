import { describe, expect, it } from 'vitest'
import type { FieldModel, ResourceModel } from '@protobase/schema'
import { keptAnswers, valuesText } from './kept-answers'

const field = (name: string, type: FieldModel['type'], extra: Partial<FieldModel> = {}) =>
  ({ name, column: name, type, nullable: true, readOnly: false, filterable: false, sortable: false, aliases: [], ...extra }) as FieldModel

const machines = {
  name: 'machines',
  primaryKey: ['id'],
  fields: { name: field('name', 'text'), host_id: field('host_id', 'relation'), start: field('start', 'boolean'), vcpus: field('vcpus', 'integer'), password: field('password', 'text', { sensitive: true }) },
} as unknown as ResourceModel

describe('keptAnswers', () => {
  it('keeps what the person gave as text, never a default or a sensitive field', () => {
    const values = { name: 'web', host_id: '3', start: false, vcpus: '4', password: 'k3f9' }
    expect(keptAnswers(machines, new Set(['name', 'host_id', 'start', 'password']), values)).toEqual({ name: 'web', host_id: '3', start: 'false' })
  })

  it('leaves out an emptied answer, so the address drops it', () => {
    expect(keptAnswers(machines, new Set(['name']), { name: '' })).toEqual({})
  })

  it('keeps how many it makes only when that is more than one', () => {
    expect(keptAnswers(machines, new Set(), {}, { name: 'count', value: 3 })).toEqual({ count: '3' })
    expect(keptAnswers(machines, new Set(), {}, { name: 'count', value: 1 })).toEqual({})
  })
})

describe('valuesText', () => {
  it('tells two addresses apart by their values', () => {
    expect(valuesText({ name: 'web', start: 'false' })).toBe('name=web&start=false')
    expect(valuesText(undefined)).toBe('')
  })
})

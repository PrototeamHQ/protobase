import { describe, expect, it } from 'vitest'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { recordTitleOf } from './record-title-of'

const model = { name: 'direct_messages', primaryKey: ['id'], fields: { id: { name: 'id', type: 'text' }, topic: { name: 'topic', type: 'text' }, member_ids_names: { name: 'member_ids_names', type: 'text' } } } as unknown as ResourceModel
const stored = { resource: 'direct_messages', title: 'topic' } as ViewModel
const derived = { ...stored, titleFrom: { reader: 'member_ids_names', fields: ['member_ids_names'] } } as ViewModel

describe('recordTitleOf', () => {
  it('titles a record by its stored title without a derived one', () => {
    expect(recordTitleOf(model, stored, { id: 'dm-1', topic: 'Launch' }, 'dm-1')).toBe('Launch')
  })

  it('titles a record by the reader field the server worked out for the reader', () => {
    expect(recordTitleOf(model, derived, { id: 'dm-1', member_ids_names: 'Sam Okafor' }, 'dm-1')).toBe('Sam Okafor')
  })

  it('shows the key while the reader field is empty, was not read, or the reader cannot read it', () => {
    expect(recordTitleOf(model, derived, { id: 'dm-1', member_ids_names: '' }, 'dm-1')).toBe('dm-1')
    expect(recordTitleOf(model, derived, { id: 'dm-1' }, 'dm-1')).toBe('dm-1')
    expect(recordTitleOf(model, { ...derived, titleFrom: { ...derived.titleFrom!, unreadable: true } }, { id: 'dm-1', member_ids_names: 'Sam Okafor' }, 'dm-1')).toBe('dm-1')
  })
})

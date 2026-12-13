// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { FieldModel, ResourceModel, ViewModel } from '@protobase/schema'
import { columnsFromModel } from './columns-from-model'

const signature: FieldModel = { name: 'signature', column: 'signature', type: 'text', nullable: true, readOnly: false, filterable: false, sortable: false, aliases: [] }
const model = { name: 'people', table: { name: 'people' }, primaryKey: ['id'], fields: { signature } } as unknown as ResourceModel
const view = { resource: 'people', fields: { signature: { html: true } }, list: { columns: ['signature'] } } as unknown as ViewModel

describe('an HTML column', () => {
  const [column] = columnsFromModel(model, view, [])

  it('shows its text on one line, without tags', () => {
    expect(column?.value?.({ id: '1', signature: '<p><b>Ann</b><br>Sales</p><script>alert(1)</script>' })).toBe('Ann Sales')
    expect(column?.value?.({ id: '2', signature: 'Ann\nSales' })).toBe('Ann Sales')
    expect(column?.value?.({ id: '3', signature: null })).toBeNull()
  })
})

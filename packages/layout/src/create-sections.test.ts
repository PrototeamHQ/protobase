import { describe, expect, it } from 'vitest'
import type { FieldModel, ResourceModel, ViewModel } from '@protobase/schema'
import { createSections as sectionsOf } from './create-sections'

const titles = { details: 'Details', otherFields: 'Other fields' }
const createSections = (model: ResourceModel, view: ViewModel | undefined) => sectionsOf(model, view, titles)

const field = (name: string, type: FieldModel['type'], extra: Partial<FieldModel> = {}) =>
  ({ name, column: name, type, nullable: false, readOnly: false, filterable: false, sortable: false, aliases: [], ...extra }) as FieldModel

const orders = {
  name: 'orders',
  primaryKey: ['id'],
  tenant: 'organizationId',
  fields: {
    id: field('id', 'uuid', { readOnly: true }),
    organizationId: field('organizationId', 'relation', { relation: { resource: 'organizations', columns: [] } }),
    number: field('number', 'text'),
    ownerId: field('ownerId', 'relation', { relation: { resource: 'users', columns: [] } }),
    status: field('status', 'enum', { enumValues: ['draft', 'shipped'] }),
    total: field('total', 'decimal'),
    paid: field('paid', 'boolean'),
    quantity: field('quantity', 'integer'),
    notes: field('notes', 'text', { nullable: true }),
    createdAt: field('createdAt', 'timestamp', { readOnly: true }),
  },
} as unknown as ResourceModel

describe('createSections', () => {
  it('lists creatable fields in one section when the view has no layout', () => {
    const [section] = createSections(orders, undefined)
    expect(section).toMatchObject({ title: 'Details', fields: ['number', 'ownerId', 'status', 'total', 'paid', 'quantity', 'notes'] })
  })

  it('keeps the view sections and adds the fields they leave out', () => {
    const view = { fields: {}, layout: [{ kind: 'section', title: 'Money', help: 'h', fields: ['total', 'createdAt', 'id'] }, { kind: 'sidebar', fields: ['status'] }] } as unknown as ViewModel
    const sections = createSections(orders, view)
    expect(sections.map((section) => [section.title, section.fields])).toEqual([
      ['Money', ['total']],
      ['Other fields', ['number', 'ownerId', 'status', 'paid', 'quantity', 'notes']],
    ])
  })

  it('leaves a section with a record condition off the create form, so its fields land in the last section', () => {
    const view = { fields: {}, layout: [{ kind: 'section', title: 'Money', fields: ['total'], when: 'status = "paid"' }] } as unknown as ViewModel
    expect(createSections(orders, view).map((section) => section.title)).toEqual(['Details'])
    expect(createSections(orders, view)[0]!.fields).toContain('total')
  })

  it('leaves off a field the view keeps off the create form, wherever the layout names it', () => {
    const view = { fields: { notes: { notOnCreate: true } }, layout: [{ kind: 'section', title: 'Order', fields: ['number', 'notes'] }] } as unknown as ViewModel
    expect(createSections(orders, view).flatMap((section) => section.fields)).not.toContain('notes')
  })

  it('puts a write-only field on the form only where a section names it', () => {
    const sealed = { ...orders, fields: { ...orders.fields, sealed: field('sealed', 'text', { sensitive: true, writeOnly: true }) } } as ResourceModel
    expect(createSections(sealed, undefined)[0]!.fields).not.toContain('sealed')
    const view = { fields: {}, layout: [{ kind: 'section', title: 'Secret', fields: ['sealed'] }] } as unknown as ViewModel
    expect(createSections(sealed, view)[0]).toMatchObject({ title: 'Secret', fields: ['sealed'] })
  })

  it('shows the sections of a group as plain sections', () => {
    const view = { fields: {}, layout: [{ kind: 'group', title: 'More', collapsed: true, items: [{ kind: 'section', title: 'Money', fields: ['total'] }] }] } as unknown as ViewModel
    expect(createSections(orders, view).map((section) => section.title)).toEqual(['Money', 'Other fields'])
  })

  it('keeps sections and fields meant only for reading out of their sections, so their fields land in the last one', () => {
    const view = {
      fields: { number: { when: 'reading' }, notes: { when: 'editing' } },
      layout: [
        { kind: 'section', title: 'Summary', fields: ['total', 'status'], when: 'reading' },
        { kind: 'section', title: 'Order', fields: ['number', 'total', 'notes'], when: 'editing' },
      ],
    } as unknown as ViewModel
    expect(createSections(orders, view).map((section) => [section.title, section.fields])).toEqual([
      ['Order', ['total', 'notes']],
      ['Other fields', ['number', 'ownerId', 'status', 'paid', 'quantity']],
    ])
  })
})

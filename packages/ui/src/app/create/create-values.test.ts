import { describe, expect, it } from 'vitest'
import { f, resource, type FieldModel, type ResourceModel, type ViewModel } from '@protobase/schema'
import { createBody, emptiedBody, hasDatabaseDefault, initialDraft, isRequired, numberDefault, openedDraft, untouchedAnswers } from './create-values'

const field = (name: string, type: FieldModel['type'], extra: Partial<FieldModel> = {}) =>
  ({ name, column: name, type, nullable: false, readOnly: false, filterable: false, sortable: false, aliases: [], ...extra }) as FieldModel

const users = { name: 'users', primaryKey: ['id'], fields: { id: field('id', 'integer', { readOnly: true }) } } as unknown as ResourceModel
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

describe('createBody', () => {
  it('sends only filled fields, with types the server accepts', () => {
    const body = createBody(orders, { users }, { number: 'SO-1', ownerId: { key: '5', label: 'Imke V.' }, status: 'draft', total: ' 12.50 ', quantity: '3', notes: '', paid: true })
    expect(body).toEqual({ number: 'SO-1', ownerId: 5, status: 'draft', total: '12.50', quantity: 3, paid: true })
  })

  it('leaves out untouched fields so defaults apply', () => {
    expect(createBody(orders, { users }, { total: '', status: '' })).toEqual({})
  })
})

describe('defaults', () => {
  const withDefaults = {
    ...orders,
    fields: {
      ...orders.fields,
      status: { ...orders.fields.status!, default: { value: 'draft' } },
      total: { ...orders.fields.total!, default: { value: '0' } },
      notes: { ...orders.fields.notes!, default: { db: true } },
      number: { ...orders.fields.number!, default: { db: true } },
      paid: { ...orders.fields.paid!, default: { value: false } },
    },
  } as unknown as ResourceModel

  const allFields = ['number', 'ownerId', 'status', 'total', 'paid', 'quantity', 'notes']

  it('prefills literal defaults but numbers, and leaves database defaults to the database', () => {
    expect(initialDraft(withDefaults, allFields)).toEqual({ status: 'draft', paid: false })
  })

  it('starts from the values the address gives, a relation as a record named by its key, over the defaults', () => {
    const given = { ownerId: '7', status: 'shipped', paid: 'true', createdAt: '2026-01-01', organizationId: '2' }
    expect(initialDraft(withDefaults, allFields, given)).toEqual({ ownerId: { key: '7', label: '7' }, status: 'shipped', paid: true })
  })

  it('does not require fields that have a default, or that can be empty', () => {
    expect(isRequired(withDefaults.fields.number!)).toBe(false)
    expect(isRequired(withDefaults.fields.status!)).toBe(false)
    expect(isRequired(orders.fields.number!)).toBe(true)
    expect(isRequired(orders.fields.notes!)).toBe(false)
    expect(isRequired(orders.fields.paid!)).toBe(false)
  })

  it("shows a number's literal default as its placeholder", () => {
    expect(numberDefault(withDefaults.fields.total!)).toBe('0')
    expect(numberDefault(withDefaults.fields.status!)).toBeUndefined()
    expect(numberDefault(orders.fields.quantity!)).toBeUndefined()
  })

  it('knows which defaults the database supplies', () => {
    expect(hasDatabaseDefault(withDefaults.fields.number!)).toBe(true)
    expect(hasDatabaseDefault(withDefaults.fields.status!)).toBe(false)
  })
})

describe('emptiedBody', () => {
  it('sends an emptied field as null where it may be, false for a boolean, and leaves out one that may not be empty', () => {
    expect(emptiedBody(orders, { number: 'A-1', notes: 'old', paid: true, total: '5' }, new Set(['notes', 'paid', 'total']))).toEqual({ number: 'A-1', notes: null, paid: false })
  })
})

describe('a relation left empty by choice', () => {
  it('is sent as null, where a default would fill it otherwise', () => {
    expect(createBody(orders, { users }, { ownerId: { key: '', label: 'Nobody' } })).toEqual({ ownerId: null })
  })
})

describe('a form filled in before', () => {
  const model = resource('readings').table('readings').fields({ id: f.integer().readOnly(), co: f.decimal({ precision: 8, scale: 3 }), safe: f.boolean(), photo: f.file().optional(), notes: f.text().optional() }).primaryKey((r) => r.id).toModel()
  const photo = { uri: 'private:main/a.png?name=a.png', name: 'a.png', type: 'image/png' }
  const answers = { co: '1.234', safe: true, photo, notes: null }
  const opened = openedDraft(model, answers)

  it('opens with its answers, as the editors hold them', () => {
    expect(opened).toEqual({ co: '1.234', safe: true, photo })
  })

  it('sends an answer nobody touched as it was given, which a Dutch reader would else read as another number', () => {
    const body = { co: '1234', safe: true, photo: photo.uri }
    expect(untouchedAnswers(model, body, new Set(['co', 'safe', 'photo']), answers)).toEqual({ co: '1.234', safe: true, photo: photo.uri })
    expect(untouchedAnswers(model, { co: '1234' }, new Set(['safe', 'photo']), answers)).toEqual({ co: '1234' })
  })
})

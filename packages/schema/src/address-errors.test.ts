import { describe, expect, it } from 'vitest'
import { addressErrors } from './address-errors'
import { f } from './fields'
import { resource } from './resource'

const customers = resource('customers').table('customers').fields({ id: f.integer(), name: f.text() }).primaryKey((r) => r.id).toModel()
const repairs = resource('repairs')
  .table('repairs')
  .fields({ id: f.integer().sortable(), customerId: f.relation('customers').filterable(), status: f.enum(['booked', 'ready']).filterable(), bike: f.text().filterable() })
  .primaryKey((r) => r.id)
  .toModel()
const models = { customers, repairs }

describe('addressErrors', () => {
  it('accepts an address whose names exist, placeholders taken from the record it sits on', () => {
    expect(addressErrors({ kind: 'list', resource: 'repairs', filter: 'customerId = {{id}} AND bike = "{{name}}"', orderBy: 'id desc' }, { models, source: customers })).toEqual([])
    expect(addressErrors({ kind: 'record', resource: 'customers', key: '{{customerId}}' }, { models, source: repairs })).toEqual([])
    expect(addressErrors({ kind: 'page', page: 'overview' }, { models, pages: new Set(['overview']) })).toEqual([])
  })

  it('names an unknown resource or page', () => {
    expect(addressErrors({ kind: 'create', resource: 'bikes' }, { models })).toEqual(['unknown resource "bikes"'])
    expect(addressErrors({ kind: 'page', page: 'nope' }, { models, pages: new Set() })).toEqual(['unknown page "nope"'])
    expect(addressErrors({ kind: 'page', page: 'claims', params: { customer: '{{nope}}' } }, { models, pages: new Set(['claims']), source: customers })).toEqual(['"{{nope}}" is not a field of customers'])
    expect(addressErrors({ kind: 'nope' } as never, { models })).toEqual(['an address\'s kind is list, record, create, page, form or home, not "nope"'])
  })

  it('takes a resource from a field of the record, naming none of its fields', () => {
    expect(addressErrors({ kind: 'list', resource: '{{name}}' }, { models, source: customers })).toEqual([])
    expect(addressErrors({ kind: 'record', resource: '{{name}}', key: '{{id}}' }, { models, source: customers })).toEqual([])
    expect(addressErrors({ kind: 'list', resource: '{{bike}}' }, { models, source: customers })).toEqual(['"{{bike}}" is not a field of customers'])
    expect(addressErrors({ kind: 'list', resource: '{{name}}', filter: 'id = 1' }, { models, source: customers })).toEqual(['a link whose resource comes from the record ("{{name}}") names no filter, order or values'])
    expect(addressErrors({ kind: 'create', resource: '{{name}}', values: { id: '1' } }, { models, source: customers })).toEqual(['a link whose resource comes from the record ("{{name}}") names no filter, order or values'])
  })

  it('takes a whole filter from a field of the record where the link checks it when drawn, and nothing else beside a resource from the record', () => {
    const filterFromRecord = true
    expect(addressErrors({ kind: 'list', resource: '{{name}}', filter: '{{name}}' }, { models, source: customers, filterFromRecord })).toEqual([])
    expect(addressErrors({ kind: 'list', resource: 'repairs', filter: '{{name}}' }, { models, source: customers, filterFromRecord })).toEqual([])
    expect(addressErrors({ kind: 'list', resource: '{{name}}', filter: '{{bike}}' }, { models, source: customers, filterFromRecord })).toEqual(['"{{bike}}" is not a field of customers'])
    expect(addressErrors({ kind: 'list', resource: '{{name}}', filter: 'id = {{id}}' }, { models, source: customers, filterFromRecord })).toEqual([
      `a link whose resource comes from the record ("{{name}}") names no order or values, and a filter only as one field, such as filter: '{{filter}}'`,
    ])
    expect(addressErrors({ kind: 'list', resource: '{{name}}', filter: '{{name}}', orderBy: 'id' }, { models, source: customers, filterFromRecord })).toHaveLength(1)
    expect(addressErrors({ kind: 'list', resource: '{{name}}', filter: '{{name}}' }, { models, source: customers })).toEqual(['a link whose resource comes from the record ("{{name}}") names no filter, order or values'])
  })

  it('names placeholders the record does not have, or that have no record', () => {
    expect(addressErrors({ kind: 'record', resource: 'customers', key: '{{ownerId}}' }, { models, source: repairs })).toEqual(['"{{ownerId}}" is not a field of repairs'])
    expect(addressErrors({ kind: 'record', resource: 'customers', key: '{{customerId}}' }, { models })).toEqual(['"{{customerId}}" takes a value from the record, but the link sits on none'])
  })

  it('accepts create values for fields of the resource, from the record, and names the others', () => {
    expect(addressErrors({ kind: 'create', resource: 'repairs', values: { customerId: '{{id}}', status: 'booked' } }, { models, source: customers })).toEqual([])
    expect(addressErrors({ kind: 'create', resource: 'repairs', values: { colour: 'red', customerId: '{{ownerId}}' } }, { models, source: customers })).toEqual([
      '"{{ownerId}}" is not a field of customers',
      'values: unknown field "colour" on repairs',
    ])
  })

  it('accepts create values of any name for a resource with a create page, still checking placeholders', () => {
    const createPages = new Set(['repairs'])
    expect(addressErrors({ kind: 'create', resource: 'repairs', values: { colour: 'red', customerId: '{{id}}' } }, { models, source: customers, createPages })).toEqual([])
    expect(addressErrors({ kind: 'create', resource: 'repairs', values: { colour: '{{ownerId}}' } }, { models, source: customers, createPages })).toEqual(['"{{ownerId}}" is not a field of customers'])
    expect(addressErrors({ kind: 'create', resource: 'customers', values: { colour: 'red' } }, { models, createPages })).toEqual(['values: unknown field "colour" on customers'])
  })

  it('names fields the filter or order does not find, whatever the placeholders hold', () => {
    expect(addressErrors({ kind: 'list', resource: 'repairs', filter: 'owner = {{id}}' }, { models, source: customers })).toEqual([expect.stringContaining('filter:')])
    expect(addressErrors({ kind: 'list', resource: 'repairs', orderBy: 'colour asc' }, { models })).toEqual([expect.stringContaining('orderBy:')])
    expect(addressErrors({ kind: 'list', resource: 'repairs', filter: 'status = ' }, { models })).toEqual([expect.stringContaining('filter:')])
  })

  it('knows the account page every app has, beside the pages it gives', () => {
    expect(addressErrors({ kind: 'page', page: 'account', tab: 'preferences' }, { models, pages: new Set(['home']) })).toEqual([])
    expect(addressErrors({ kind: 'page', page: 'accounts' }, { models, pages: new Set(['home']) })).toEqual(['unknown page "accounts"'])
  })
})

describe('a form about a record', () => {
  const jobs = resource('jobs').table('jobs').fields({ id: f.integer(), number: f.text(), parent: f.relation('jobs').optional(), customer: f.relation('customers') }).primaryKey((r) => r.number).toModel()
  const seats = resource('seats').table('seats').fields({ row: f.integer(), seat: f.integer() }).primaryKey((r) => [r.row, r.seat]).toModel()
  const errors = (about: { resource: string; key: string }, source = jobs) => addressErrors({ kind: 'form', about }, { models: { ...models, jobs, seats }, source })

  it('names it by its key, of its own or as another record holds it', () => {
    for (const key of ['{{number}}', '{{parent}}', '2027-4']) expect(errors({ resource: 'jobs', key })).toEqual([])
    expect(errors({ resource: 'customers', key: '{{customer}}' })).toEqual([])
    expect(addressErrors({ kind: 'form', form: 'contact' }, { models })).toEqual([])
  })

  it('is refused over a field that is not its key, a key of several fields and an unknown resource', () => {
    expect(errors({ resource: 'jobs', key: '{{id}}' })).toEqual(['about: "{{id}}" is not the key of a record of jobs, whose key is "number"'])
    expect(errors({ resource: 'customers', key: '{{number}}' })).toEqual(['about: "{{number}}" is not the key of a record of customers, whose key is "id"'])
    expect(errors({ resource: 'seats', key: '{{row}}' }, seats)).toEqual(['about: "{{row}}" is not the key of a record of seats, whose key is "row" and "seat"'])
    expect(errors({ resource: 'bikes', key: '{{number}}' })).toEqual(['about: unknown resource "bikes"'])
  })
})

describe('the app root', () => {
  it('is an address every app has, naming nothing to check', () => {
    expect(addressErrors({ kind: 'home' }, { models })).toEqual([])
  })
})

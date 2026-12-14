import { compileReadPlan } from '@protobase/layout'
import { documentPlan } from './check-documents'
import { describe, expect, it } from 'vitest'
import type { ToolRecords } from '../assistant/records'
import { documentData } from './document-data'
import { models, node } from './test-models'

const lines = Array.from({ length: 5 }, (_, index) => ({ id: index + 1, invoiceId: 7, description: `Line ${index + 1}` }))
const clients = [{ id: 3, name: 'Ada', vip: true }]

// Records that answer lists of invoice lines two to a page, and of clients by key, writing down every list
const fakeRecords = () => {
  const asked: { resource: string; params: Record<string, unknown> }[] = []
  const list: ToolRecords['list'] = async (resource, params = {}) => {
    asked.push({ resource, params })
    if (resource === 'clients') return { items: clients, next_page_token: '', total_size: clients.length } as never
    const start = Number(params.page_token || 0)
    const next = start + 2 < lines.length ? String(start + 2) : ''
    return { items: lines.slice(start, start + 2), next_page_token: next, total_size: lines.length } as never
  }
  return { asked, records: { list, aggregate: async () => ({ groups: [] }) as never, get: async () => Promise.reject(new Error('not read on its own')) } }
}

const invoice = { id: 7, number: 'INV-7', clientId: 3 }
const linesList = node('ReferenceManyField', { reference: 'invoice_lines', target: 'invoiceId', sort: ['id'] }, node('RecordsIterator', {}, node('TextField', { source: 'description' })))
const tree = node('Document', { resource: 'invoices' }, linesList)

describe('documentData', () => {
  it("reads every page of a list of the document's own record before drawing starts", async () => {
    const { asked, records } = fakeRecords()
    const { plan } = compileReadPlan(tree, { models, root: 'invoices' })
    const data = await documentData({ records, models, plan, resource: 'invoices', record: invoice })
    expect(asked.map((each) => each.params.page_token ?? '')).toEqual(['', '2', '4'])
    expect(data.rows('/children/0', data.scope).map((row) => row.description)).toEqual(['Line 1', 'Line 2', 'Line 3', 'Line 4', 'Line 5'])
    expect(data.rows('/children/9', data.scope)).toEqual([])
  })

  it('decides a condition on the record, through its relations, and on a count of records', async () => {
    const { asked, records } = fakeRecords()
    const { plan } = compileReadPlan(node('Document', { resource: 'invoices' }), { models, root: 'invoices' })
    const data = await documentData({ records, models, plan, resource: 'invoices', record: invoice })
    expect(await data.holds("number = 'INV-7'", data.scope)).toBe(true)
    expect(await data.holds('clientId.vip = true', data.scope)).toBe(true)
    expect(await data.holds("clientId.name = 'Bob'", data.scope)).toBe(false)
    expect(await data.holds('invoice_lines.count > 4', data.scope)).toBe(true)
    expect(asked.map((each) => each.resource)).toEqual(['clients', 'invoice_lines'])
  })

  it('follows a relation of the nearest record only with `this.`', async () => {
    const { records } = fakeRecords()
    const { plan } = compileReadPlan(node('Document', { resource: 'invoices' }), { models, root: 'invoices' })
    const data = await documentData({ records, models, plan, resource: 'invoices', record: invoice })
    expect(await data.holds('this.clientId.vip = true', data.scope)).toBe(true)
    expect(await data.holds('this.clientId.vip = true', { ...data.scope, stack: [{ record: lines[0]! }] })).toBe(false)
    expect(await data.holds('clientId.vip = true', { ...data.scope, stack: [{ record: lines[0]! }] })).toBe(true)
  })

  it("follows a relation of the document's own record with `@root.`, from inside another record too", async () => {
    const { records } = fakeRecords()
    const { plan } = compileReadPlan(node('Document', { resource: 'invoices' }), { models, root: 'invoices' })
    const data = await documentData({ records, models, plan, resource: 'invoices', record: invoice })
    for (const scope of [data.scope, { ...data.scope, stack: [{ record: { id: 9, clientId: 8 } }] }]) {
      expect(await data.value('@root.clientId.name', scope)).toBe('Ada')
      expect(await data.holds('@root.clientId.vip = true', scope)).toBe(true)
    }
    expect(await data.value('@root.number', data.scope)).toBe('INV-7')
  })

  it('takes a count above the most a list counts as more than that, whatever the estimate', async () => {
    const list: ToolRecords['list'] = async () => ({ items: [], next_page_token: '', total_size_estimate: 0 }) as never
    const { plan } = compileReadPlan(node('Document', { resource: 'invoices' }), { models, root: 'invoices' })
    const data = await documentData({ records: { list, aggregate: async () => ({ groups: [] }) as never, get: async () => Promise.reject(new Error('not read on its own')) }, models, plan, resource: 'invoices', record: invoice })
    expect(await data.holds('invoice_lines.count > 10000', data.scope)).toBe(true)
  })

  it('reads every record of a list inside a record the document reads, past one page and past its perPage', async () => {
    const asked: Record<string, unknown>[] = []
    // The client's 30 invoices, ten to a page
    const clientInvoices = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, clientId: 3, number: `INV-${index + 1}` }))
    const list: ToolRecords['list'] = async (resource, params = {}) => {
      if (resource === 'clients') return { items: clients, next_page_token: '' } as never
      asked.push(params)
      const start = Number(params.page_token || 0)
      const size = Math.min(10, Number(params.page_size ?? 10))
      return { items: clientInvoices.slice(start, start + size), next_page_token: start + size < clientInvoices.length ? String(start + size) : '' } as never
    }
    const others = node('ReferenceField', { source: 'clientId', reference: 'clients' }, node('ReferenceManyField', { reference: 'invoices', target: 'clientId', perPage: 5 }, node('RecordsIterator', {}, node('TextField', { source: 'number' }))))
    const plan = documentPlan(node('Document', { resource: 'invoices' }, others), models, 'invoices')
    const data = await documentData({ records: { list, aggregate: async () => ({ groups: [] }) as never, get: async () => Promise.reject(new Error('not read on its own')) }, models, plan, resource: 'invoices', record: invoice })
    const client = data.rows('/children/0', data.scope)[0]!
    const scope = { ...data.scope, stack: [{ record: client }] } as never
    expect(data.rows('/children/0/children/0', scope)).toHaveLength(30)
    expect(asked.every((params) => params.limit_per === undefined)).toBe(true)
  })

  it('reads a value through a relation and through a lookup field, as a condition does, and no other record for a field of its own', async () => {
    const { asked, records } = fakeRecords()
    // The clients' rows hold `vip` as a lookup's value
    const { vip, ...fields } = models.clients!.fields
    const looked = { ...models, clients: { ...models.clients!, fields, lookups: { vip: vip! } } }
    const { plan } = compileReadPlan(node('Document', { resource: 'invoices' }), { models, root: 'invoices' })
    const data = await documentData({ records, models: looked, plan, resource: 'invoices', record: invoice })
    expect(await data.value('number', data.scope)).toBe('INV-7')
    expect(asked).toEqual([])
    expect(await data.value('clientId.name', data.scope)).toBe('Ada')
    expect(await data.value('clientId.vip', data.scope)).toBe(true)
    expect(await data.holds('clientId.vip = true', data.scope)).toBe(true)
    expect(asked).toHaveLength(1)
  })

  it('counts a resource once, however often a condition asks', async () => {
    const { asked, records } = fakeRecords()
    const { plan } = compileReadPlan(node('Document', { resource: 'invoices' }), { models, root: 'invoices' })
    const data = await documentData({ records, models, plan, resource: 'invoices', record: invoice })
    const answers = await Promise.all(lines.map((line) => data.holds('invoice_lines.count > 4', { ...data.scope, stack: [{ record: line }] })))
    expect(answers).toEqual(lines.map(() => true))
    expect(asked).toHaveLength(1)
  })

  it('reads one page for a block that shows one record', async () => {
    const { asked, records } = fakeRecords()
    const last = node('RecordCard', { resource: 'invoice_lines', sort: 'id desc' }, node('TextField', { source: 'description' }))
    const plan = documentPlan(node('Document', { resource: 'invoices' }, last), models, 'invoices')
    const data = await documentData({ records, models, plan, resource: 'invoices', record: invoice })
    expect(asked).toHaveLength(1)
    expect(data.rows('/children/0', data.scope)).not.toEqual([])
  })
})

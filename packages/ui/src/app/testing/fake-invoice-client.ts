import type { BatchOp, Client } from '@protobase/client'
import type { ResourceModel, ViewModel } from '@protobase/schema'

const field = (name: string, type: string, extra: Record<string, unknown> = {}) => ({ name, column: name, type, nullable: false, readOnly: false, filterable: false, sortable: false, aliases: [], ...extra })

const invoices = {
  name: 'invoices',
  table: { schema: 'sales', name: 'invoices' },
  primaryKey: ['id'],
  fields: { id: field('id', 'text', { readOnly: true }), number: field('number', 'text'), status: field('status', 'enum', { enumValues: ['draft', 'sent'] }) },
} as unknown as ResourceModel

const invoiceLines = {
  name: 'invoice_lines',
  table: { schema: 'sales', name: 'invoice_lines' },
  primaryKey: ['id'],
  fields: {
    id: field('id', 'text', { readOnly: true }),
    invoice_id: field('invoice_id', 'relation', { relation: { resource: 'invoices', columns: ['invoice_id'] } }),
    position: field('position', 'integer', { sortable: true }),
    description: field('description', 'text'),
    quantity: field('quantity', 'integer'),
    unit_price: field('unit_price', 'decimal'),
    note: field('note', 'text', { nullable: true }),
    cost_centre: field('cost_centre', 'text', { nullable: true }),
  },
  position: { field: 'position', within: 'invoice_id' },
} as unknown as ResourceModel

const view = (resource: string, extra: object) => ({ resource, fields: {}, filters: [], layout: [], actions: [], ...extra }) as unknown as ViewModel

const lines = ['Line A', 'Line B', 'Line C'].map((description, index) => ({ id: `l${index + 1}`, invoice_id: 'i1', position: index + 1, description, quantity: index + 1, unit_price: '10.00', note: index === 0 ? 'Measured on site' : null, cost_centre: null, etag: `"l${index + 1}-v1"` }))

export type FakeInvoiceClient = { client: Client; batches: BatchOp[][] }

/**
 * A server with one invoice and three lines; `batchWrite` records what Save sends, or fails the way you say. With
 * `locked` the invoice cannot be changed, as an issued one, and with `details` a line's note and cost centre are behind
 * its Details, the note though the list has a column for it.
 */
export const fakeInvoiceClient = ({ failBatch, locked = false, details = false }: { failBatch?: () => Error; locked?: boolean; details?: boolean } = {}): FakeInvoiceClient => {
  const batches: BatchOp[][] = []
  const client = {
    meta: async () => ({
      status: 'modified' as const,
      etag: '"meta"',
      meta: {
        appName: 'Protobase',
        resources: [invoices, invoiceLines],
        views: [
          view('invoices', {
            icon: 'file-text',
            names: { singular: 'Invoice', plural: 'Invoices' },
            fields: { number: { format: 'code' }, status: { valueLabels: { draft: 'Draft', sent: 'Sent' }, valueColors: { sent: 'blue' } } },
            list: { columns: ['number'] },
            layout: [
              { kind: 'section', title: 'Details', fields: ['number', 'status'] },
              { kind: 'related', title: 'Lines', help: 'What the document bills for. Edit a line in place, add one, or drag the handle to change the order; Save applies it all.', resource: 'invoice_lines', field: 'invoice_id', lines: details ? { details: ['note', 'cost_centre'] } : true },
            ],
          }),
          view('invoice_lines', { names: { singular: 'Invoice line', plural: 'Invoice lines' }, nav: { hidden: true }, list: { columns: ['description', 'quantity', 'unit_price', ...(details ? ['note'] : [])] }, fields: { quantity: { format: 'signed' }, note: { label: 'Note', help: 'Printed under the line.' } } }),
        ],
        permissions: {},
      },
    }),
    get: async () => ({ record: { id: 'i1', number: 'INV-1', status: locked ? 'sent' : 'draft' }, etag: '"v1"', ...(locked && { permissions: { update: false, delete: false } }) }),
    list: async (resource: string) => ({ items: resource === 'invoice_lines' ? lines : [{ id: 'i1', number: 'INV-1', status: 'draft', etag: '"v1"' }], nextPageToken: '', totalSizeEstimate: 3 }),
    batchWrite: async (ops: BatchOp[]) => {
      batches.push(ops)
      if (failBatch) throw failBatch()
      return { results: [] }
    },
  } as unknown as Client
  return { client, batches }
}

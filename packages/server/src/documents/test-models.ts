import type { DocumentModel, LayoutNode, LayoutValue } from '@protobase/layout'
import { f, resource } from '@protobase/schema'

// Invoices of clients, with lines, for the tests of documents: the models, and a document of a tree's children.

export const clients = resource('clients').table('clients').fields({ id: f.integer(), name: f.text(), vip: f.boolean() }).primaryKey((r) => r.id)
export const invoices = resource('invoices')
  .table('invoices')
  .fields({ id: f.integer(), number: f.text(), clientId: f.relation('clients'), pdf: f.file().optional(), notes: f.text().optional() })
  .primaryKey((r) => r.id)
export const invoiceLines = resource('invoice_lines')
  .table('invoice_lines')
  .fields({ id: f.integer().sortable(), invoiceId: f.relation('invoices').filterable(), description: f.text() })
  .primaryKey((r) => r.id)

export const models = Object.fromEntries([clients, invoices, invoiceLines].map((each) => each.toModel()).map((model) => [model.name, model]))

export const node = (type: string, props: Record<string, LayoutValue> = {}, ...children: LayoutNode[]): LayoutNode => ({ type, props, children })

/** A document of invoices named `name`, its root a `Document` holding `children`. */
export const invoiceDocument = (name: string, children: LayoutNode[] = [], extra: Partial<DocumentModel> = {}): DocumentModel => ({
  name,
  resource: 'invoices',
  tree: node('Document', { resource: 'invoices' }, ...children),
  ...extra,
})

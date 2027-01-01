import { f, resource } from '@protobase/schema'

/** sales.invoice_lines. Unique: (invoice_id, position) */
export const invoiceLines = resource('invoice_lines')
  .table('sales.invoice_lines')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    invoice_id: f.relation('invoices').filterable().sortable(),
    organization_id: f.text().readOnly(),
    position: f.integer().sortable(),
    description: f.text(),
    quantity: f.integer(),
    unit_price: f.decimal({ precision: 12, scale: 2 }),
    line_total: f.decimal({ precision: 14, scale: 2 }).optional().readOnly(),
    created_at: f.timestamp().readOnly().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .position((r) => r.position, { within: (r) => r.invoice_id })
  // Whoever may not read an invoice, such as a customer another one's, reads none of its lines
  .parent((r) => r.invoice_id, 'read')

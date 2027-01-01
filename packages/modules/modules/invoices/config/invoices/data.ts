import { f, resource } from '@protobase/schema'
import type { InvoiceMoney } from '../money'

/**
 * sales.invoices. Unique: (organization_id, number). The database numbers an invoice without a number, takes its VAT
 * rate from the tax rate and keeps its totals in step with its lines.
 */
export const invoicesIn = ({ currency }: InvoiceMoney) => resource('invoices')
  .table('sales.invoices')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    number: f.text().filterable().sortable().dbDefault(),
    company_id: f.relation('companies').filterable().sortable(),
    // The customer's address, which "Send to customer" mails
    company_email: f.text().lookup({ via: 'company_id', field: 'email' }),
    status: f.enum(['draft', 'sent', 'paid', 'overdue']).default('draft').filterable().sortable(),
    issued_at: f.date().filterable().sortable(),
    due_at: f.date(),
    currency_code: currency === undefined ? f.relation('currencies') : f.relation('currencies').readOnly(),
    tax_rate_id: f.relation('tax_rates').optional(),
    vat_rate: f.decimal({ precision: 4, scale: 2 }).optional(),
    subtotal: f.decimal({ precision: 14, scale: 2 }).readOnly().default('0'),
    vat: f.decimal({ precision: 14, scale: 2 }).readOnly().default('0'),
    total: f.decimal({ precision: 14, scale: 2 }).readOnly().default('0'),
    created_at: f.timestamp().readOnly().filterable().sortable().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .search((r) => [r.number])
  .prepare((values, { operation }) => (currency !== undefined && operation === 'create' ? { ...values, currency_code: currency } : values))

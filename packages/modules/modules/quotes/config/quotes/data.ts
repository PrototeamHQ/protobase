import { f, resource } from '@protobase/schema'
import type { QuoteMoney } from '../money'

/**
 * sales.quotes. Unique: (organization_id, number). The database numbers a quote without a number, takes its VAT rate
 * from the tax rate and keeps its totals in step with its lines: with options, those of the chosen one, until then the
 * recommended one, or else the first.
 */
export const quotesIn = ({ currency }: QuoteMoney) => resource('quotes')
  .table('sales.quotes')
  .fields({
    id: f.bigint().readOnly().filterable().sortable().dbDefault(),
    organization_id: f.text().readOnly(),
    number: f.text().filterable().sortable().dbDefault(),
    company_id: f.relation('companies').filterable().sortable(),
    // The customer's address, which "Send to customer" mails
    company_email: f.text().lookup({ via: 'company_id', field: 'email' }),
    person_id: f.relation('people').optional().filterable().sortable(),
    status: f.enum(['draft', 'sent', 'accepted', 'declined']).default('draft').filterable().sortable(),
    issued_at: f.date().filterable().sortable(),
    valid_until: f.date(),
    currency_code: currency === undefined ? f.relation('currencies') : f.relation('currencies').readOnly(),
    tax_rate_id: f.relation('tax_rates').optional(),
    vat_rate: f.decimal({ precision: 4, scale: 2 }).optional(),
    subtotal: f.decimal({ precision: 14, scale: 2 }).readOnly().default('0'),
    vat: f.decimal({ precision: 14, scale: 2 }).readOnly().default('0'),
    total: f.decimal({ precision: 14, scale: 2 }).readOnly().default('0'),
    option_count: f.integer().readOnly().default(0),
    chosen_option_id: f.relation('quote_options').optional().filterable().sortable(),
    notes: f.text().optional(),
    created_at: f.timestamp().readOnly().filterable().sortable().dbDefault(),
    updated_at: f.timestamp().readOnly().dbDefault(),
  })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .search((r) => [r.number])
  .checks({ quotes_option_chosen: { field: 'chosen_option_id', label: 'An accepted quote with options needs the option the customer chose. Pick that first, or take back the acceptance.' } })
  .prepare((values, { operation }) => (currency !== undefined && operation === 'create' ? { ...values, currency_code: currency } : values))

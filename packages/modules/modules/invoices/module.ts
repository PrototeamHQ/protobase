import { defineModule } from '@protobase/config'
import { z } from 'zod'
import { companyInvoicesIn } from './config/companies/invoices'
import { invoiceLinesViewIn } from './config/invoice_lines/ui'
import { invoicesIn } from './config/invoices/data'
import { invoicesViewIn } from './config/invoices/ui'

/** Invoices to companies, with their lines, VAT, numbers and due dates. */
export const invoices = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'invoices',
    description: "Invoices to companies with lines, VAT, automatic numbers and an overdue status set when the due date passes. Fits an app that bills customers. Add it with financials({ invoices: true }), which brings what it needs.",
    export: 'invoices',
    version: '0.14.2',
    protobase: '*',
    requirements: [
      { package: '@protobase/modules', module: 'contacts', range: '*', reason: 'An invoice is addressed to a company' },
      { package: '@protobase/modules', module: 'currencies', range: '*', reason: 'An invoice is in a currency. financials() includes it' },
      { package: '@protobase/modules', module: 'taxes', range: '*', reason: 'An invoice takes its VAT rate from a tax rate. financials() includes it' },
      { package: '@protobase/modules', module: 'numbering', range: '*', reason: 'An invoice takes its number from a series. financials() includes it' },
    ],
    links: [{ with: '@protobase/modules/products', link: '@protobase/modules/invoice_products', group: 'financials({ invoices: true })' }],
  },
  z.strictObject({
    currency: z.string().regex(/^[A-Z]{3}$/).optional().describe('The ISO code of the currency every invoice is in, such as EUR. Left out, each invoice names its own.'),
  }),
  ({ currency }) => ({
    config: {
      jobs: {
        'mark-invoice-overdue': {
          description: 'An invoice still sent and unpaid once its due date has passed becomes overdue.',
          arguments: { invoiceId: 'bigint' },
        },
        'mark-overdue-invoices': {
          description: 'Every night, the sent invoices that passed their due date, such as imported ones that never had a check enqueued.',
          schedule: '0 2 * * *',
        },
      },
      // A sent invoice gets the check of its payment, in the write's own transaction.
      writeHooks: ['schedule-overdue-check'],
    },
    resources: () => ({
      companyInvoices: companyInvoicesIn({ currency }),
      invoices: invoicesIn({ currency }),
      invoicesView: invoicesViewIn({ currency }),
      invoiceLinesView: invoiceLinesViewIn({ currency }),
    }),
  }),
)

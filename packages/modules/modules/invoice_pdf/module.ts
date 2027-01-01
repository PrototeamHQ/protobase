import { defineModule } from '@protobase/config'
import { z } from 'zod'

/** The PDF of an invoice, and the button that opens it. */
export const invoicePdf = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'invoice_pdf',
    description: "The PDF of an invoice, with a button to open it. financials() adds it with invoices; pass invoice_pdf: false to leave it out.",
    export: 'invoicePdf',
    version: '0.14.2',
    protobase: '*',
    requirements: [
      { package: '@protobase/modules', module: 'invoices', range: '*', reason: 'It draws an invoice' },
    ],
  },
  z.strictObject({}),
  () => ({
    appSettings: [{
      path: 'documents.renderers',
      reason: 'The PDF is drawn by @protobase/documents, which you install too. Pass invoice_pdf: false to financials() to do without.',
      value: ['@protobase/documents/server'],
    }],
  }),
)

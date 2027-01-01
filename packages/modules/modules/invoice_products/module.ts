import { defineModule } from '@protobase/config'
import { z } from 'zod'

/** The product each invoice line bills. */
export const invoiceProducts = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'invoice_products',
    description: "The product each invoice line bills. financials() adds it with invoices; pass invoice_products: false to bill without a catalog.",
    export: 'invoiceProducts',
    version: '0.14.2',
    protobase: '*',
    requirements: [
      { package: '@protobase/modules', module: 'invoices', range: '*', reason: 'It adds the product to invoice lines' },
      { package: '@protobase/modules', module: 'products', range: '*', reason: 'An invoice line names the product it bills. Pass invoice_products: false to financials() to bill without products' },
    ],
  },
  z.strictObject({}),
)

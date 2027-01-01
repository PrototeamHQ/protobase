import { defineModule } from '@protobase/config'
import { z } from 'zod'

/** The product each quote line sells. */
export const quoteProducts = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'quote_products',
    description: "The product each quote line sells. financials() adds it with quotes; pass quote_products: false to do without a catalog.",
    export: 'quoteProducts',
    version: '0.14.2',
    protobase: '*',
    requirements: [
      { package: '@protobase/modules', module: 'quotes', range: '*', reason: 'It adds the product to quote lines' },
      { package: '@protobase/modules', module: 'products', range: '*', reason: 'A quote line names the product it sells. Pass quote_products: false to financials() to do without products' },
    ],
  },
  z.strictObject({}),
)

import { defineModule } from '@protobase/config'
import { z } from 'zod'

/** The product each order line sells. */
export const orderProducts = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'order_products',
    description: "The product each order line sells. financials() adds it with orders; pass order_products: false to do without a catalog.",
    export: 'orderProducts',
    version: '0.14.2',
    protobase: '*',
    requirements: [
      { package: '@protobase/modules', module: 'orders', range: '*', reason: 'It adds the product to order lines' },
      { package: '@protobase/modules', module: 'products', range: '*', reason: 'An order line names the product it sells. Pass order_products: false to financials() to do without products' },
    ],
  },
  z.strictObject({}),
)

import { defineModule } from '@protobase/config'
import { z } from 'zod'
import { companyOrdersIn } from './config/companies/orders'
import { orderLinesViewIn } from './config/order_lines/ui'
import { ordersIn } from './config/orders/data'
import { ordersViewIn } from './config/orders/ui'

/** Orders from companies, with their lines, VAT, numbers and delivery status. */
export const orders = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'orders',
    description: "Orders from companies with lines, VAT, automatic numbers and a status from draft to delivered. Fits an app that sells to companies. Add it with financials({ orders: true }), which brings what it needs.",
    export: 'orders',
    version: '0.14.2',
    protobase: '*',
    requirements: [
      { package: '@protobase/modules', module: 'contacts', range: '*', reason: 'An order comes from a company' },
      { package: '@protobase/modules', module: 'currencies', range: '*', reason: 'An order is in a currency. financials() includes it' },
      { package: '@protobase/modules', module: 'taxes', range: '*', reason: 'An order takes its VAT rate from a tax rate. financials() includes it' },
      { package: '@protobase/modules', module: 'numbering', range: '*', reason: 'An order takes its number from a series. financials() includes it' },
    ],
    links: [
      { with: '@protobase/modules/products', link: '@protobase/modules/order_products', group: 'financials({ orders: true })' },
      { with: '@protobase/modules/invoices', link: '@protobase/modules/order_invoices', group: 'financials({ orders: true, invoices: true })' },
    ],
  },
  z.strictObject({
    currency: z.string().regex(/^[A-Z]{3}$/).optional().describe('The ISO code of the currency every order is in, such as EUR. Left out, each order names its own.'),
  }),
  ({ currency }) => ({
    resources: () => ({
      companyOrders: companyOrdersIn({ currency }),
      orders: ordersIn({ currency }),
      ordersView: ordersViewIn({ currency }),
      orderLinesView: orderLinesViewIn({ currency }),
    }),
  }),
)

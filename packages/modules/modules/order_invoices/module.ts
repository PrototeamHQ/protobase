import { defineModule } from '@protobase/config'
import { z } from 'zod'
import { orderInvoicesIn } from './config/orders'

/** The invoice that bills an order. */
export const orderInvoices = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'order_invoices',
    description: "A button that bills an order in an invoice with the same lines, and the order on the invoice. financials() adds it with orders and invoices.",
    export: 'orderInvoices',
    version: '0.14.2',
    protobase: '*',
    requirements: [
      { package: '@protobase/modules', module: 'orders', range: '*', reason: 'It makes an invoice from an order' },
      { package: '@protobase/modules', module: 'invoices', range: '*', reason: 'It makes an invoice from an order' },
    ],
  },
  z.strictObject({
    currency: z.string().regex(/^[A-Z]{3}$/).optional().describe('The currency invoices() is given, if any. financials() passes it on.'),
  }),
  ({ currency }) => ({ resources: () => ({ orderInvoices: orderInvoicesIn({ currency }) }) }),
)

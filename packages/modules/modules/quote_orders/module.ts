import { defineModule } from '@protobase/config'
import { z } from 'zod'
import { quoteOrdersIn } from './config/quotes'

/** The order an accepted quote becomes. */
export const quoteOrders = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'quote_orders',
    description: "A button that turns an accepted quote into an order with the same lines, those of the chosen option when it has options, and the quote on the order. financials() adds it with quotes and orders.",
    export: 'quoteOrders',
    version: '0.14.2',
    protobase: '*',
    requirements: [
      { package: '@protobase/modules', module: 'quotes', range: '*', reason: 'It makes an order from a quote' },
      { package: '@protobase/modules', module: 'orders', range: '*', reason: 'It makes an order from a quote' },
    ],
  },
  z.strictObject({
    currency: z.string().regex(/^[A-Z]{3}$/).optional().describe('The currency orders() is given, if any. financials() passes it on.'),
  }),
  ({ currency }) => ({ resources: () => ({ quoteOrders: quoteOrdersIn({ currency }) }) }),
)

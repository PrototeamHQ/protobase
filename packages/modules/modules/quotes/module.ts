import { defineModule } from '@protobase/config'
import { z } from 'zod'
import { companyQuotesIn } from './config/companies/quotes'
import { quoteLinesViewIn } from './config/quote_lines/ui'
import { quoteOptionsViewIn } from './config/quote_options/ui'
import { quotesIn } from './config/quotes/data'
import { quotesViewIn } from './config/quotes/ui'

/** Quotes to companies, with their options, lines, VAT, numbers and the customer's answer. */
export const quotes = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'quotes',
    description: "Quotes to companies with lines, VAT, automatic numbers, options to choose from such as Good, Better and Best, and the customer's answer. Fits an app that offers a price before the work starts. Add it with financials({ quotes: true }), which brings what it needs.",
    export: 'quotes',
    version: '0.14.2',
    protobase: '*',
    requirements: [
      { package: '@protobase/modules', module: 'contacts', range: '*', reason: 'A quote is addressed to a company' },
      { package: '@protobase/modules', module: 'currencies', range: '*', reason: 'A quote is in a currency. financials() includes it' },
      { package: '@protobase/modules', module: 'taxes', range: '*', reason: 'A quote takes its VAT rate from a tax rate. financials() includes it' },
      { package: '@protobase/modules', module: 'numbering', range: '*', reason: 'A quote takes its number from a series. financials() includes it' },
    ],
    links: [
      { with: '@protobase/modules/products', link: '@protobase/modules/quote_products', group: 'financials({ quotes: true })' },
      { with: '@protobase/modules/orders', link: '@protobase/modules/quote_orders', group: 'financials({ quotes: true, orders: true })' },
    ],
  },
  z.strictObject({
    currency: z.string().regex(/^[A-Z]{3}$/).optional().describe('The ISO code of the currency every quote is in, such as EUR. Left out, each quote names its own.'),
  }),
  ({ currency }) => ({
    resources: () => ({
      companyQuotes: companyQuotesIn({ currency }),
      quotes: quotesIn({ currency }),
      quotesView: quotesViewIn({ currency }),
      quoteLinesView: quoteLinesViewIn({ currency }),
      quoteOptionsView: quoteOptionsViewIn({ currency }),
    }),
  }),
)

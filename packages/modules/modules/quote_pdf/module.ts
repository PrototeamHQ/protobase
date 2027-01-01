import { defineModule } from '@protobase/config'
import { z } from 'zod'

/** The PDF of a quote, and the button that opens it. */
export const quotePdf = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'quote_pdf',
    description: "The PDF of a quote, its options side by side, with a button to open it. financials() adds it with quotes; pass quote_pdf: false to leave it out.",
    export: 'quotePdf',
    version: '0.14.2',
    protobase: '*',
    requirements: [
      { package: '@protobase/modules', module: 'quotes', range: '*', reason: 'It draws a quote' },
    ],
  },
  z.strictObject({}),
  () => ({
    appSettings: [{
      path: 'documents.renderers',
      reason: 'The PDF is drawn by @protobase/documents, which you install too. Pass quote_pdf: false to financials() to do without.',
      value: ['@protobase/documents/server'],
    }],
  }),
)

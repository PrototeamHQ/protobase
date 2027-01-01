import { defineModule } from '@protobase/config'
import { z } from 'zod'

/** The world's currencies by ISO code, which prices and invoices are in. */
export const currencies = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'currencies',
    description: "The world's currencies by ISO code, which prices and invoices are in. Other modules need it; it comes with financials().",
    export: 'currencies',
    version: '0.14.2',
    protobase: '*',
  },
  z.strictObject({}),
)

import { defineModule } from '@protobase/config'
import { z } from 'zod'

/** A catalog of products with prices, in a tree of categories. */
export const products = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'products',
    description: "A catalog of products with prices, in a tree of categories. Fits an app that sells or bills things from a list.",
    export: 'products',
    version: '0.14.2',
    protobase: '*',
    requirements: [
      { package: '@protobase/modules', module: 'currencies', range: '*', reason: 'A product has a price in a currency. financials() includes it' },
    ],
  },
  z.strictObject({}),
  () => ({
    appSettings: [{
      path: 'authenticate.tenant', reason: 'Products belong to an organization.', example: 'main',
      unless: { path: 'auth.organizations.enabled', value: true },
    }],
  }),
)

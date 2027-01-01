import { defineModule } from '@protobase/config'
import { z } from 'zod'

/** The tax rates an organization charges, one of them the default. */
export const taxes = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'taxes',
    description: "The tax rates an organization charges, one of them the default. Quotes, orders and invoices need it; it comes with financials().",
    export: 'taxes',
    version: '0.14.2',
    protobase: '*',
  },
  z.strictObject({}),
  () => ({
    appSettings: [{
      path: 'authenticate.tenant', reason: 'Tax rates belong to an organization.', example: 'main',
      unless: { path: 'auth.organizations.enabled', value: true },
    }],
  }),
)

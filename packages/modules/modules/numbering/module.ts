import { defineModule } from '@protobase/config'
import { z } from 'zod'

/** Number series that count up without gaps and start again each year, such as INV-2026-000001. */
export const numbering = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'numbering',
    description: "Number series that count up without gaps and start again each year, such as INV-2026-000001. Quotes, orders and invoices need it; it comes with financials().",
    export: 'numbering',
    version: '0.14.2',
    protobase: '*',
  },
  z.strictObject({}),
  () => ({
    appSettings: [{
      path: 'authenticate.tenant', reason: 'Number series belong to an organization.', example: 'main',
      unless: { path: 'auth.organizations.enabled', value: true },
    }],
  }),
)

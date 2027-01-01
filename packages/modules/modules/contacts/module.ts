import { defineModule } from '@protobase/config'
import { z } from 'zod'

/** Companies, the people who work there, and tags to group companies by. */
export const contacts = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'contacts',
    description: "Companies, the people who work there, and tags to group companies by. Fits an app that keeps track of the companies it deals with.",
    export: 'contacts',
    version: '0.14.2',
    protobase: '*',
  },
  z.strictObject({}),
  () => ({
    appSettings: [{
      path: 'authenticate.tenant', reason: 'Companies and people belong to an organization.', example: 'main',
      unless: { path: 'auth.organizations.enabled', value: true },
    }],
  }),
)

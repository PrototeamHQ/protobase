import { defineModule } from '@protobase/config'
import { z } from 'zod'

/** The people who work for the organization, each with a job, a manager and maybe an account. */
export const staff = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'staff',
    description: "The people who work for an organization, with their job, department, manager and whether they still work there. Fits an app that plans or assigns work, or keeps a staff list.",
    export: 'staff',
    version: '0.14.2',
    protobase: '*',
  },
  z.strictObject({}),
  () => ({
    appSettings: [{
      path: 'authenticate.tenant', reason: 'Employees belong to an organization.', example: 'main',
      unless: { path: 'auth.organizations.enabled', value: true },
    }],
  }),
)

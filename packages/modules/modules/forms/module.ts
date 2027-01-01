import { defineModule } from '@protobase/config'
import { z } from 'zod'
import { formsAbout } from './config/about-records'
import { formLinksIn } from './config/form_links/data'
import { formSubmissionsIn } from './config/form_submissions/data'
import { formTemplatesIn } from './config/form_templates/data'
import { formTemplatesViewIn } from './config/form_templates/ui'
import { storedFormsIn } from './config/stored-forms'

/** The forms a business defines itself, and every one that was filled in. */
export const forms = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'forms',
    description: "Forms the business defines itself, such as an inspection or a survey, each with its own questions. Every form filled in is kept with its answers, and found by its kind and by what was answered.",
    export: 'forms',
    version: '0.14.2',
    protobase: '*',
  },
  z.strictObject({
    about: z.array(z.strictObject({
      resource: z.string().describe('The resource, by its name, such as jobs.'),
      label: z.string().describe('What people call one of its records, such as Job.'),
      key: z.string().default('id').describe('Its primary key field.'),
    })).default([]).describe('The resources whose records forms can be filled in about. Each record page then lists its forms and has a button to fill one in.'),
  }),
  ({ about }) => ({
    extends: about.map(({ resource }) => resource),
    resources: () => ({
      formTemplates: formTemplatesIn(about),
      formTemplatesView: formTemplatesViewIn(about),
      formSubmissions: formSubmissionsIn(about),
      formLinks: formLinksIn(about),
      storedForms: storedFormsIn(about),
      ...Object.fromEntries(about.map((each) => [`formsAbout_${each.resource}`, formsAbout(each)])),
    }),
  }),
)

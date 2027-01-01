import { defineModule } from '@protobase/config'
import { z } from 'zod'

/** The forms a business defines itself, and every one that was filled in. */
export const forms = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'forms',
    description: "Forms the business defines itself, such as a CO reading, an inspection or a survey, each with its own questions. Every form filled in is kept with its answers, and found by its kind and by what was answered.",
    export: 'forms',
    version: '0.14.2',
    protobase: '*',
  },
  z.strictObject({}),
)

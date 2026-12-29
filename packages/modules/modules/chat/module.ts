import { defineModule } from '@protobase/config'
import { z } from 'zod'
import { chatRequirements } from './requirements'

/** Adds the app's conversations and messages. */
export const chat = defineModule(
  import.meta.url,
  { package: '@protobase/modules', id: 'chat', export: 'chat', version: '0.1.0', protobase: '*' },
  z.strictObject({}),
  () => ({ appSettings: chatRequirements }),
)

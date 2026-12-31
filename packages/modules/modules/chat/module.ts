import { defineModule } from '@protobase/config'
import { z } from 'zod'
import { chatRequirements } from './requirements'

/** Adds the app's conversations and messages. */
export const chat = defineModule(
  import.meta.url,
  {
    package: '@protobase/modules',
    id: 'chat',
    description: "Public and private channels for the app's signed-in users, with live messages, thread replies, mentions and search. Fits when people should talk to each other inside the app, rather than comment on a single record, which needs no module.",
    export: 'chat',
    version: '0.14.2',
    protobase: '*',
  },
  z.strictObject({}),
  () => ({ appSettings: chatRequirements }),
)

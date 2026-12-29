import { defineModule } from '@protobase/config'
import { z } from 'zod'

export const extra = defineModule(import.meta.url, {
  id: 'extra', export: 'extra', package: 'fixture', version: '1.0.0', protobase: '*',
  requirements: [{ package: 'fixture', module: 'entries', range: '*', reason: 'Uses the entries table' }],
}, z.object({ enabled: z.boolean() }))

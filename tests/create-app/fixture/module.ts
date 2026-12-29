import { defineModule } from '@protobase/config'
import { f, resource } from '@protobase/schema'
import { z } from 'zod'

export const entries = defineModule(import.meta.url, {
  id: 'entries', export: 'entries', package: '@fixture/modules', version: '1.0.0', protobase: '*',
}, z.object({ table: z.literal('entries'), visible: z.boolean().default(true) }), ({ table }) => ({
  resources: () => ({
    entries: resource('entries').table(table).fields({ id: f.integer(), body: f.text() }).primaryKey((r) => r.id),
  }),
}), { visible: {} })

export { extra } from './modules/extra/module'

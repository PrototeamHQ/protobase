import { extendResource, f, resource } from '@protobase/schema'
import { expectTypeOf, it } from 'vitest'
import type { RecordIn } from './types'

it('includes the fields of the enabled config exports in typed layouts', () => {
  const entries = resource('entries').fields({ title: f.text() })
  const colour = extendResource('entries', { fields: { colour: f.enum(['red', 'blue']).optional() } })
  const priority = extendResource('entries', { fields: { priority: f.integer() } })
  const tags = extendResource('notes', { fields: { tag: f.text() } })
  type App = { entries: typeof entries; colour: typeof colour; priority: typeof priority; tags: typeof tags }
  expectTypeOf<RecordIn<App, 'entries'>>().toEqualTypeOf<{ readonly title: string; readonly colour: 'red' | 'blue' | null; readonly priority: number }>()
})

it('types field hints by the selected enum field', () => {
  extendResource('entries', {
    fields: { status: f.enum(['queued', 'done']), description: f.text() },
    fieldViews: (field) => {
      const status = field('status')
      expectTypeOf<Parameters<typeof status.waitingValues>[0]>().toEqualTypeOf<readonly ('queued' | 'done')[]>()
      return [status.waitingValues(['queued']), field('description').label('Description')]
    },
  })
})

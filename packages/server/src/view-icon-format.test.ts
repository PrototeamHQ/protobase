import { describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import { checkViews } from './check-views'
import type { Registry } from './registry'

const volumes = resource('volumes').table('volumes').fields({ id: f.integer(), size: f.bigint(), unshaped: f.boolean(), note: f.text(), ratio: f.decimal({ precision: 5, scale: 2 }) }).primaryKey((r) => r.id)
const registry = { entries: [{ name: 'volumes', model: volumes.toModel() }] } as unknown as Registry

describe('field formats', () => {
  it("takes an icon on a boolean and bytes on a whole number", () => {
    const shown = view<typeof volumes>('volumes').fields((r) => ({ unshaped: r.unshaped.format('icon', { icon: 'circle-help', label: 'Not shaped yet' }), size: r.size.format('bytes') }))
    expect(() => checkViews(registry, [shown.toModel()])).not.toThrow()
  })

  it('refuses an icon on a field that is no boolean, and bytes on one that is no whole number', () => {
    expect(() => checkViews(registry, [view<typeof volumes>('volumes').fields((r) => ({ note: r.note.format('icon', { icon: 'tag', label: 'Noted' }) })).toModel()])).toThrow(`format('icon') of "note" needs a boolean field, not text`)
    expect(() => checkViews(registry, [view<typeof volumes>('volumes').fields((r) => ({ ratio: r.ratio.format('bytes') })).toModel()])).toThrow(`format('bytes') of "ratio" needs an integer field, not decimal`)
  })
})

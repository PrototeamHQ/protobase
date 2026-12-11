import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { isCaptured } from './capture-sql'

const marks = resource('marks').table('marks').fields({ id: f.integer(), seen: f.boolean() }).primaryKey((r) => r.id)

describe('isCaptured', () => {
  it('captures a live resource, but not one whose live queries come from the change stream alone', () => {
    expect(isCaptured(marks.live().toModel())).toBe(true)
    expect(isCaptured(marks.live({ triggers: false }).toModel())).toBe(false)
    expect(isCaptured(marks.live({ triggers: false }).history().toModel())).toBe(true)
  })
})

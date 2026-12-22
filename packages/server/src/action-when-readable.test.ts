import { describe, expect, it } from 'vitest'
import type { ActionModel } from '@protobase/schema'
import { whenReadable } from './action-when-readable'
import type { Entry } from './registry'

const entry = { model: { fields: { id: {}, locked: {}, status: {} }, lookups: { customer_vip: {} }, readers: { margin_ok: {} } } } as unknown as Entry
const unlock = { name: 'unlock', label: 'Unlock', when: 'NOT locked AND @user.roles:"admin"' } as unknown as ActionModel

describe('whenReadable', () => {
  it("runs an action whose condition reads only fields the caller's record holds", () => {
    expect(whenReadable(unlock, entry, { id: 1, locked: true })).toBe(true)
    expect(whenReadable({ ...unlock, when: undefined } as ActionModel, entry, { id: 1 })).toBe(true)
  })

  it('runs none whose condition reads a field the caller may not read, where a negation would hold', () => {
    expect(whenReadable(unlock, entry, { id: 1 })).toBe(false)
  })

  it('runs none whose condition reads a lookup or reader field the caller may not read', () => {
    const byLookup = { ...unlock, when: 'NOT customer_vip' } as ActionModel
    const byReader = { ...unlock, when: 'NOT margin_ok' } as ActionModel
    expect(whenReadable(byLookup, entry, { id: 1 })).toBe(false)
    expect(whenReadable(byReader, entry, { id: 1 })).toBe(false)
    expect(whenReadable(byLookup, entry, { id: 1, customer_vip: false })).toBe(true)
  })
})

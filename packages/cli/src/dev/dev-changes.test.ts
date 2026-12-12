import { describe, expect, it } from 'vitest'
import { devSlot } from './dev-changes'

describe('devSlot', () => {
  it("names a slot after the database, with its name's digest so names that read alike get slots of their own", () => {
    const names = ['app-a', 'app_a', 'App_A'].map((name) => devSlot(`postgres://protobase@127.0.0.1:5432/${name}`))
    expect(new Set(names).size).toBe(3)
    for (const name of names) expect(name).toMatch(/^protobase_dev_app_a_[0-9a-f]{8}$/)
    expect(devSlot('postgres://protobase@127.0.0.1:5432/app_a')).toBe(names[1])
  })

  it('stays within the 63 characters of a Postgres name for a long database name', () => {
    expect(devSlot(`postgres://protobase@127.0.0.1:5432/${'d'.repeat(80)}`).length).toBeLessThanOrEqual(63)
  })
})

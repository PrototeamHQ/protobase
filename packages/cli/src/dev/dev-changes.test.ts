import { describe, expect, it } from 'vitest'
import { devSlot, generatedColumns } from './dev-changes'

describe('devSlot', () => {
  it("names a slot after the database, with its name's digest so names that read alike get slots of their own", () => {
    const names = ['app-a', 'app_a', 'App_A'].map((name) => devSlot(name))
    expect(new Set(names).size).toBe(3)
    for (const name of names) expect(name).toMatch(/^protobase_dev_app_a_[0-9a-f]{8}$/)
    expect(devSlot('app_a')).toBe(names[1])
  })

  it('stays within the 63 characters of a Postgres name for a long database name', () => {
    expect(devSlot('d'.repeat(80)).length).toBeLessThanOrEqual(63)
  })
})

describe('generatedColumns', () => {
  it('publishes stored generated columns from Postgres 18, which knows the option, and says nothing before it', () => {
    expect(`create publication p for all tables${generatedColumns(180007)}`).toBe('create publication p for all tables with (publish_generated_columns = stored)')
    expect(generatedColumns(170006)).toBe('')
  })
})

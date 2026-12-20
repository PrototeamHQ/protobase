import { describe, expect, it } from 'vitest'
import { scopeValue } from '@protobase/layout'
import { flowPath, holdsOn } from './flow-steps'

describe("a flow step's condition", () => {
  const lookup = (path: string) => scopeValue({ stack: [], root: { id: 7, trial: true }, form: { plan: 'pro' }, data: { choice: { asks_production: true } } }, flowPath(path))

  it('reads the record by bare name, the inputs as @form and the answers as @data', () => {
    expect(holdsOn("trial = true AND @form.plan = 'pro'", lookup)).toBe(true)
    expect(holdsOn('@data.choice.asks_production = true', lookup)).toBe(true)
    expect(holdsOn("@form.plan = 'starter'", lookup)).toBe(false)
  })

  it('holds without one', () => {
    expect(holdsOn(undefined, lookup)).toBe(true)
  })
})

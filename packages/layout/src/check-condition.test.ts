import { describe, expect, it } from 'vitest'
import { conditionFindings, conditionProblems, conditionReadable, rootedConditionProblems } from './check-condition'
import { models } from './testing/models'

describe('rootedConditionProblems', () => {
  it("reads the page record's own fields as @root, never one through a relation, which its record does not hold", () => {
    expect(rootedConditionProblems("@root.status = 'active'", 'invoices', 'subscriptions', models)).toEqual([])
    expect(rootedConditionProblems('@root.plan = 1', 'invoices', 'subscriptions', models)).toEqual([])
    expect(rootedConditionProblems("@root.plan.name = 'Pro'", 'invoices', 'subscriptions', models)).toEqual([`"when" reads @root.plan.name through a relation, which is read where the record is: name the page record's own fields only`])
  })
})

describe('conditionProblems', () => {
  it('accepts fields, relation paths and counts', () => {
    expect(conditionProblems('status = "active"', 'subscriptions', models)).toEqual([])
    expect(conditionProblems('plan.name = "Pro"', 'subscriptions', models)).toEqual([])
    expect(conditionProblems('plans.count > 1', 'subscriptions', models)).toEqual([])
  })

  it('takes a boolean field named alone, and refuses another field named alone, which tests nothing it means', () => {
    expect(conditionProblems('isDefault', 'paymentMethods', models)).toEqual([])
    expect(conditionProblems('NOT isDefault', 'paymentMethods', models)).toEqual([])
    expect(conditionProblems('brand', 'paymentMethods', models)).toEqual([`"when" names "brand" alone, which tests that it is true, but it is no boolean field: compare it, as brand = '...', or test that it is set, as brand:*`])
  })

  it('refuses a syntax error', () => {
    expect(conditionProblems('status =', 'subscriptions', models)[0]).toMatch(/^"when" is not a valid condition: /)
  })

  it('refuses a field the record does not have', () => {
    expect(conditionProblems('nope = 1', 'subscriptions', models)).toEqual(['unknown field "nope" on subscriptions'])
  })

  it('refuses counting a resource that is not one', () => {
    expect(conditionProblems('nope.count > 1', 'subscriptions', models)).toEqual(['"when" counts "nope", which is not a resource'])
  })

  it('lets a condition without a record only count', () => {
    expect(conditionProblems('status = "a"', undefined, models)).toHaveLength(1)
    expect(conditionProblems('plans.count > 1', undefined, models)).toEqual([])
  })
})

describe('conditionFindings', () => {
  it('takes a boolean field of the record around it named alone, and refuses another field named alone', () => {
    const input = { models, scope: { stack: [], root: 'paymentMethods' }, params: new Set<string>() }
    expect(conditionFindings('isDefault OR NOT isDefault', input).problems).toEqual([])
    expect(conditionFindings('brand', input).problems).toEqual([`"when" names "brand" alone, which tests that it is true, but it is no boolean field: compare it, as brand = '...', or test that it is set, as brand:*`])
  })
})

describe('conditionReadable', () => {
  it('is true while every name is in the models and false otherwise', () => {
    expect(conditionReadable('status = "active"', 'subscriptions', models)).toBe(true)
    expect(conditionReadable('nope = 1', 'subscriptions', models)).toBe(false)
    expect(conditionReadable('status =', 'subscriptions', models)).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { asksFirst, pickRule } from './pick-rule'

const rules = [
  { label: 'Request changes', when: "verdict = 'changes_requested'", fields: ['review_note'] },
  { label: 'Approve', when: "verdict = 'approved'" },
]

describe('pickRule', () => {
  it('is the first rule whose condition holds on the record with the new value', () => {
    expect(pickRule(rules, { id: 1, verdict: null }, 'verdict', 'changes_requested')).toBe(rules[0])
    expect(pickRule(rules, { id: 1, verdict: 'changes_requested' }, 'verdict', 'approved')).toBe(rules[1])
  })

  it('is none when no rule holds, so the change is a plain one', () => {
    expect(pickRule(rules, { id: 1 }, 'verdict', 'pending')).toBeUndefined()
    expect(pickRule(undefined, { id: 1 }, 'verdict', 'approved')).toBeUndefined()
  })

  it('asks first only with a question or fields', () => {
    expect([asksFirst(rules[0]!), asksFirst(rules[1]!), asksFirst({ label: 'Sure', confirm: 'Really?' })]).toEqual([true, false, true])
  })
})

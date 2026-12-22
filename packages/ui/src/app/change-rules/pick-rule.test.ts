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

  it("reads the record page's own record as @root, and nothing away from one", () => {
    const last = [{ label: 'Approve the last', root: 'gos', when: "verdict = 'approved' AND @root.undecided = 1", confirm: 'This starts the go.' }]
    expect(pickRule(last, { verdict: null }, 'verdict', 'approved', { undecided: 1 })?.label).toBe('Approve the last')
    expect(pickRule(last, { verdict: null }, 'verdict', 'approved', { undecided: 2 })).toBeUndefined()
    expect(pickRule(last, { verdict: null }, 'verdict', 'approved')).toBeUndefined()
  })

  it('reads what the session says of the person as @user, so a rule for those who are not admins skips an admin', () => {
    const others = [{ label: 'Ask why', when: 'NOT @user.roles:"admin"', confirm: 'Why?' }]
    expect(pickRule(others, { verdict: null }, 'verdict', 'approved', undefined, { '@user.roles': ['admin'] })).toBeUndefined()
    expect(pickRule(others, { verdict: null }, 'verdict', 'approved', undefined, { '@user.roles': ['member'] })?.label).toBe('Ask why')
  })
})

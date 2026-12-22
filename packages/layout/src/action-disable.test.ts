import { describe, expect, it } from 'vitest'
import { disableProblems, distinctReasons, heldDisables } from './action-disable'
import { models } from './testing/models'

const disable = [
  { when: 'NOT isDefault', reason: 'Only the default card pays: {{brand}} ends in {{last4}}.', offer: 'makeDefault' },
  { when: "brand = 'amex'", reason: 'This shop takes no Amex.' },
]

describe('heldDisables', () => {
  it('gives each condition that holds on the record, its reason filled from it, with its offer', () => {
    expect(heldDisables(disable, { isDefault: false, brand: 'amex', last4: '0005' })).toEqual([
      { reason: 'Only the default card pays: amex ends in 0005.', offer: 'makeDefault' },
      { reason: 'This shop takes no Amex.' },
    ])
    expect(heldDisables(disable, { isDefault: true, brand: 'visa', last4: '4242' })).toEqual([])
  })

  it('says when a condition only explains, so the button looks enabled', () => {
    expect(heldDisables([{ when: 'NOT isDefault', reason: 'Not yet.', looksEnabled: true }], { isDefault: false })).toEqual([{ reason: 'Not yet.', looksEnabled: true }])
  })

  it("reads a condition's @user path from what the page gives it, so it holds for some readers only", () => {
    const staffOnly = [{ when: 'NOT @user.roles:"admin"', reason: 'Only an admin may.' }]
    const reader = (roles: string[]) => (path: string) => (path === '@user.roles' ? roles : undefined)
    expect(heldDisables(staffOnly, { isDefault: false }, reader(['admin']))).toEqual([])
    expect(heldDisables(staffOnly, { isDefault: false }, reader(['member']))).toEqual([{ reason: 'Only an admin may.' }])
  })

  it('holds nothing without conditions or without a record', () => {
    expect(heldDisables(undefined, { isDefault: false })).toEqual([])
    expect(heldDisables(disable, undefined)).toEqual([])
  })

  it('throws on a condition that does not parse, which the server refuses at startup', () => {
    expect(() => heldDisables([{ when: 'brand = ', reason: 'x' }], { brand: 'visa' })).toThrow(/<Action disable when="brand = ">/)
  })

  it('names each reason once', () => {
    expect(distinctReasons([{ reason: 'a' }, { reason: 'b', offer: 'x' }, { reason: 'a' }])).toEqual(['a', 'b'])
  })
})

describe('disableProblems', () => {
  const check = { models, resource: 'paymentMethods', actions: new Set(['makeDefault']) }

  it('takes conditions over the record, reasons that name its fields and offers of its view', () => {
    expect(disableProblems(disable, check)).toEqual([])
  })

  it('refuses a count or a path through a relation, which the button cannot read where the record is', () => {
    const on = { models, resource: 'subscriptions', actions: new Set<string>() }
    expect(disableProblems([{ when: 'invoices.count > 0', reason: 'Has invoices' }], on).join('\n')).toContain('counts "invoices"')
    expect(disableProblems([{ when: "plan.name = 'Pro'", reason: 'Pro' }], on).join('\n')).toContain('through a relation')
  })

  it('names a condition, a reason slot or an offer the record does not have', () => {
    expect(disableProblems([{ when: 'nope = 1', reason: 'Ends in {{lst4}}.', offer: 'remove' }, { when: 'isDefault', reason: ' ' }], check)).toEqual([
      'disable[0]: unknown field "nope" on paymentMethods',
      'disable[0]: reason: unknown field "lst4" on paymentMethods',
      `disable[0]: offers no action "remove" on paymentMethods; declare it with view('paymentMethods').actions(...)`,
      'disable[1]: "reason" is empty',
    ])
  })
})

describe('disable conditions over the scope', () => {
  const merging = [{ when: '@action.merge.running', reason: 'Merging {{title}}…' }]

  it('hold while what they read of the scope holds, the reason filled from the record', () => {
    const around = (running: boolean) => (path: string) => (path === '@action.merge.running' ? running : undefined)
    expect(heldDisables(merging, { title: 'v2' }, around(true))).toEqual([{ reason: 'Merging v2…' }])
    expect(heldDisables(merging, { title: 'v2' }, around(false))).toEqual([])
  })
  it('are checked at startup as other conditions over the scope are', () => {
    const check = { models, resource: 'paymentMethods', actions: new Set<string>() }
    expect(disableProblems([{ when: '@action.merge.running', reason: 'Merging…' }], check)).toEqual([])
    expect(disableProblems([{ when: '@action.merge', reason: 'x' }], check).join('\n')).toMatch(/@action takes an action's name/)
  })
})

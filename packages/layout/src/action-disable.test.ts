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

  it('names a condition, a reason slot or an offer the record does not have', () => {
    expect(disableProblems([{ when: 'nope = 1', reason: 'Ends in {{lst4}}.', offer: 'remove' }, { when: 'isDefault', reason: ' ' }], check)).toEqual([
      'disable[0]: unknown field "nope" on paymentMethods',
      'disable[0]: reason: unknown field "lst4" on paymentMethods',
      `disable[0]: offers no action "remove" on paymentMethods; declare it with view('paymentMethods').actions(...)`,
      'disable[1]: "reason" is empty',
    ])
  })
})

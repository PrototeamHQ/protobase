import { describe, expect, it } from 'vitest'
import { flowParts, functionReadKey, queryText } from './flow-steps'

describe('flowParts', () => {
  it('keeps the calls before the first dialog apart and gives each dialog the calls its button runs', () => {
    const steps = [{ call: 'a' }, { dialog: 'one' }, { call: 'b' }, { call: 'c' }, { dialog: 'two' }, { call: 'd' }]
    expect(flowParts(steps)).toEqual({
      lead: [{ call: 'a' }],
      parts: [
        { dialog: 'one', calls: [{ call: 'b' }, { call: 'c' }], buttons: [] },
        { dialog: 'two', calls: [{ call: 'd' }], buttons: [] },
      ],
    })
  })

  it("gives each dialog the buttons beside its own, apart from the calls its own button runs", () => {
    const test = { label: 'Send test email', calls: [{ call: 'test-mail' }] }
    expect(flowParts([{ dialog: 'mail', buttons: [test] }, { call: 'set-mail' }]).parts).toEqual([{ dialog: 'mail', calls: [{ call: 'set-mail' }], buttons: [test] }])
  })

  it('runs a flow without a dialog as leading calls alone', () => {
    expect(flowParts([{ call: 'a' }, { call: 'b' }])).toEqual({ lead: [{ call: 'a' }, { call: 'b' }], parts: [] })
  })

  it('ends with its go step, after the calls of the last dialog or the leading calls', () => {
    const go = { go: '{{@data.signin.url}}', newTab: true }
    expect(flowParts([{ dialog: 'one' }, { call: 'a', name: 'signin' }, go])).toEqual({ lead: [], parts: [{ dialog: 'one', calls: [{ call: 'a', name: 'signin' }], buttons: [] }], go })
    expect(flowParts([{ call: 'a', name: 'signin' }, go])).toEqual({ lead: [{ call: 'a', name: 'signin' }], parts: [], go })
  })
})

describe('functionReadKey', () => {
  it('tells apart one function read for resources that different APIs serve', () => {
    expect(functionReadKey('invoices', 'send-preview', { id: '7' })).not.toEqual(functionReadKey('tickets', 'send-preview', { id: '7' }))
    expect(functionReadKey('invoices', 'send-preview', { id: '7' })).toEqual(functionReadKey('invoices', 'send-preview', { id: '7' }))
  })
})

describe('queryText', () => {
  it('leaves out a parameter without a value and writes the others as text', () => {
    expect(queryText({ id: 7, kind: 'send', from: undefined, to: null, empty: '', on: true, list: ['a'] })).toEqual({ id: '7', kind: 'send', empty: '', on: 'true', list: '["a"]' })
  })
})

import { describe, expect, it } from 'vitest'
import { flowParts, functionReadKey, queryText } from './flow-steps'

describe('flowParts', () => {
  it('keeps the calls before the first dialog apart and gives each dialog the calls its button runs', () => {
    const steps = [{ call: 'a' }, { dialog: 'one' }, { call: 'b' }, { call: 'c' }, { dialog: 'two' }, { call: 'd' }]
    expect(flowParts(steps)).toEqual({
      lead: [{ call: 'a' }],
      parts: [
        { dialog: 'one', calls: [{ call: 'b' }, { call: 'c' }] },
        { dialog: 'two', calls: [{ call: 'd' }] },
      ],
    })
  })

  it('runs a flow without a dialog as leading calls alone', () => {
    expect(flowParts([{ call: 'a' }, { call: 'b' }])).toEqual({ lead: [{ call: 'a' }, { call: 'b' }], parts: [] })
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

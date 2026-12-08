import { describe, expect, it } from 'vitest'
import { flowParts, queryText } from './flow-steps'

describe('flowParts', () => {
  it('gives each dialog the calls its button runs, those before the first dialog included', () => {
    const steps = [{ call: 'a' }, { dialog: 'one' }, { call: 'b' }, { call: 'c' }, { dialog: 'two' }, { call: 'd' }]
    expect(flowParts(steps)).toEqual({
      parts: [
        { dialog: 'one', calls: [{ call: 'a' }, { call: 'b' }, { call: 'c' }] },
        { dialog: 'two', calls: [{ call: 'd' }] },
      ],
      calls: [],
    })
  })

  it('runs a flow without a dialog as calls alone', () => {
    expect(flowParts([{ call: 'a' }, { call: 'b' }])).toEqual({ parts: [], calls: [{ call: 'a' }, { call: 'b' }] })
  })
})

describe('queryText', () => {
  it('leaves out a parameter without a value and writes the others as text', () => {
    expect(queryText({ id: 7, kind: 'send', from: undefined, to: null, empty: '', on: true, list: ['a'] })).toEqual({ id: '7', kind: 'send', empty: '', on: 'true', list: '["a"]' })
  })
})

import { describe, expect, it } from 'vitest'
import { wholePlaceholder } from '@protobase/schema/internal'
import { filledValue } from './form-scope'

const scope = { stack: [], form: { to: 'ap@client.example' }, data: { preview: { senders: ['a', 'b'], number: 7 } } }

describe('filledValue', () => {
  it('keeps the value of one whole slot, so a list stays a list and a number a number', () => {
    expect(filledValue(scope, '{{@data.preview.senders}}', wholePlaceholder)).toEqual(['a', 'b'])
    expect(filledValue(scope, '{{@data.preview.number}}', wholePlaceholder)).toBe(7)
  })

  it('fills the slots inside a longer text as text', () => {
    expect(filledValue(scope, 'Invoice {{@data.preview.number}} to {{@form.to}}', wholePlaceholder)).toBe('Invoice 7 to ap@client.example')
    expect(filledValue(scope, 'plain', wholePlaceholder)).toBe('plain')
  })
})

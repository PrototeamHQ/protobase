import { describe, expect, it } from 'vitest'
import { Action } from '../blocks'
import { RecordRepeater, RelatedList } from '../list-blocks'
import type { LayoutNode } from '../node'
import { renderText } from './render-text'

// A step's waits, one too vague to sign
const waits = [
  { id: 1, title: 'Billing on the shop', unclear: null },
  { id: 2, title: 'Rotate the key', unclear: 'It does not say which key.' },
]
const disable = [{ when: 'NOT isNull(unclear)', reason: 'Too vague to sign: {{unclear}}', offer: 'clearer' }]
const list = (...children: LayoutNode[]) => RelatedList({ reference: 'waits', target: 'step_id', children })
const records = () => waits

describe("an Action block's text form where its disable holds it back", () => {
  it('reads as disabled with why on a record its condition holds on, and as its label elsewhere', () => {
    const each = list(RecordRepeater({ children: Action({ name: 'approve', label: 'Approve', disable }) }))
    expect(renderText(each, { record: { id: 9 }, records })).toBe('Approve\n\nApprove (disabled: Too vague to sign: It does not say which key.)')
  })

  it('in a list, reads as its label while one record is ready, and with all as disabled while any is not', () => {
    expect(renderText(list(Action({ name: 'approve', label: 'Approve', disable })), { record: { id: 9 }, records })).toBe('Approve')
    expect(renderText(list(Action({ name: 'approve', label: 'Approve', disable, all: true })), { record: { id: 9 }, records })).toBe('Approve (disabled: Too vague to sign: It does not say which key.)')
  })
})

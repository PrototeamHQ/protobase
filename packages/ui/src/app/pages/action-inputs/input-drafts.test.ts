// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { ActionInputModel } from '@protobase/schema'
import { clearDrafts, keepDraft, withDrafts } from './input-drafts'
import { startingAnswers } from './input-answers'

const note: ActionInputModel = { name: 'note', kind: 'text', label: 'Note', required: true, multiline: true, from: 'verdict_note', draft: true }
const reason: ActionInputModel = { name: 'reason', kind: 'text', label: 'Reason', required: false }

describe('action input drafts', () => {
  it('starts a text from its field on the one record, and from a draft kept for that record until the action ran', () => {
    const inputs = [note, reason]
    expect(startingAnswers(inputs, [{ verdict_note: 'Saved last time' }])).toEqual({ note: 'Saved last time', reason: '' })
    expect(startingAnswers(inputs, [{ verdict_note: 'a' }, { verdict_note: 'b' }])).toEqual({ note: '', reason: '' })
    keepDraft(inputs, 'files:7:request_changes', 'note', 'Typed, not sent')
    keepDraft(inputs, 'files:7:request_changes', 'reason', 'Not kept')
    expect(withDrafts(startingAnswers(inputs, [{ verdict_note: 'Saved' }]), inputs, 'files:7:request_changes')).toEqual({ note: 'Typed, not sent', reason: '' })
    expect(withDrafts({ note: 'Saved', reason: '' }, inputs, 'files:8:request_changes')).toEqual({ note: 'Saved', reason: '' })
    clearDrafts(inputs, 'files:7:request_changes')
    expect(withDrafts({ note: 'Saved', reason: '' }, inputs, 'files:7:request_changes')).toEqual({ note: 'Saved', reason: '' })
  })
})

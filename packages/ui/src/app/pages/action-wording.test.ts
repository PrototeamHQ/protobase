import { describe, expect, it } from 'vitest'
import type { ActionInputModel, ActionModel } from '@protobase/schema'
import { filledWording, introOf, wordedInputs } from './action-wording'

const action: ActionModel = { name: 'approve', label: 'Approve', bulk: false, confirm: 'Sure?', run: { kind: 'update', values: { status: 'approved' } } }
const checked: ActionInputModel = { kind: 'checklist', name: 'checked', label: 'Checked', required: true, from: 'checklist' }
const note: ActionInputModel = { kind: 'text', name: 'note', label: 'Note', required: false }
const value = (path: string) => (path === 'text' ? 'Approve the release' : '')

describe("an Action block's wording of its dialog", () => {
  it('fills the slots of its title, intro and inputs', () => {
    expect(filledWording({ title: '{{text}}', intro: 'Sign off {{text}}.', inputs: { checked: { label: 'For {{text}}', empty: 'Nothing to tick.' } } }, value)).toEqual({
      title: 'Approve the release',
      intro: 'Sign off Approve the release.',
      inputs: { checked: { label: 'For Approve the release', empty: 'Nothing to tick.' } },
    })
    expect(filledWording({}, value)).toEqual({})
  })

  it("puts its intro under the title instead of the action's confirm, or none with false", () => {
    expect(introOf(action, undefined)).toBe('Sure?')
    expect(introOf(action, { intro: 'Tick each detail.' })).toBe('Tick each detail.')
    expect(introOf(action, { intro: false })).toBeUndefined()
  })

  it('words the inputs it names over their own label and help', () => {
    expect(wordedInputs([checked, note], { inputs: { checked: { label: 'What you checked', help: 'Only what you tick is covered.' } } })).toEqual([
      { ...checked, label: 'What you checked', help: 'Only what you tick is covered.' },
      note,
    ])
    expect(wordedInputs([note], undefined)).toEqual([note])
  })

  it('hides an input\'s label it words as false, and keeps the condition that holds its dialog\'s button', () => {
    expect(wordedInputs([checked], { inputs: { checked: { label: false, help: 'Tick each detail.' } } })).toEqual([{ ...checked, labelHidden: true, help: 'Tick each detail.' }])
    expect(filledWording({ submitDisabled: 'NOT @form.valid', inputs: { checked: { label: false } } }, value)).toEqual({ submitDisabled: 'NOT @form.valid', inputs: { checked: { label: false } } })
  })

  // Its button's words read the dialog's form, `@form.sending`, so they are filled where the dialog draws, not here
  it("keeps its dialog's own button text as written, and where focus goes as it opens", () => {
    expect(filledWording({ submit: 'Done with {{text}}', initialFocus: 'cancel' }, value)).toEqual({ submit: 'Done with {{text}}', initialFocus: 'cancel' })
  })
})

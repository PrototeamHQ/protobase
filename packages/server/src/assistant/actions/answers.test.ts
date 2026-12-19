import type { ActionInputModel } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import type { DialogInput } from './dialog-walk'
import { flowAnswerErrors } from './flow-answers'
import { updateAnswers } from './input-answers'

const dialogInput = (name: string, rest: Partial<DialogInput> = {}): DialogInput => ({ name, block: 'Input', type: 'text', label: name, required: false, settled: true, when: [], ...rest })
const texts = { locale: 'en', messages: { 'errors.required': '{label} is a must' } }

describe('flowAnswerErrors', () => {
  it('refuses what the dialog refuses, each under its input and label, worded by the app where it words them', () => {
    const inputs = [dialogInput('name', { label: 'Name', required: true }), dialogInput('cc', { label: 'Copy to', type: 'email' }), dialogInput('seats', { type: 'number' }), dialogInput('plan', { choices: [{ id: 'pro', name: 'Pro' }] }), dialogInput('vat', { required: true, when: ["kind = 'b2b'"] })]
    const answers = { cc: 'ann', seats: 'many', plan: 'gold', color: 'red' }
    expect(flowAnswerErrors(inputs, answers, answers, texts, 'en')).toEqual([
      { input: 'color', message: 'color is no input of this action' },
      { input: 'name', label: 'Name', message: 'Name is a must' },
      { input: 'cc', label: 'Copy to', message: 'Enter one email address, such as name@example.com' },
      { input: 'seats', label: 'seats', message: 'Enter a number' },
      { input: 'plan', label: 'plan', message: 'plan takes one of its choices' },
    ])
  })

  it("checks an answer to an input asked under a condition it cannot tell about, though it need not be answered", () => {
    const inputs = [dialogInput('cc', { type: 'email', required: true, when: ["customer.kind = 'business'"] })]
    expect(flowAnswerErrors(inputs, {}, {}, undefined, 'en')).toEqual([])
    expect(flowAnswerErrors(inputs, { cc: 'bad' }, { cc: 'bad' }, undefined, 'en')).toEqual([{ input: 'cc', label: 'cc', message: 'Enter one email address, such as name@example.com' }])
  })

  it('refuses a date that is no day of the calendar as YYYY-MM-DD, as the dialog does', () => {
    const inputs = [dialogInput('due_on', { label: 'Due on', type: 'date' })]
    expect(flowAnswerErrors(inputs, { due_on: '2026-02-30' }, { due_on: '2026-02-30' }, undefined, 'en')).toEqual([{ input: 'due_on', label: 'Due on', message: 'Enter a date as YYYY-MM-DD' }])
    expect(flowAnswerErrors(inputs, { due_on: '2026-12-19' }, { due_on: '2026-12-19' }, undefined, 'en')).toEqual([])
  })

  it('takes answers the dialog takes', () => {
    const inputs = [dialogInput('cc', { type: 'email' }), dialogInput('seats', { type: 'number' })]
    expect(flowAnswerErrors(inputs, {}, { cc: 'ann@shop.example', seats: 3 }, undefined, 'nl')).toEqual([])
  })
})

describe('updateAnswers', () => {
  const inputs: ActionInputModel[] = [
    { name: 'reason', kind: 'text', label: 'Reason', required: true, max: 5 },
    { name: 'hours', kind: 'integer', label: 'Hours', required: false },
    { name: 'plan', kind: 'choice', label: 'Plan', required: false, options: [{ value: 'pro', label: 'Pro' }, { value: 'free', label: 'Free' }], default: 'pro' },
    { name: 'note', kind: 'text', label: 'Note', required: true, when: "plan = 'free'" },
    { name: 'checks', kind: 'checklist', label: 'Checks', required: true, items: ['Backup made'] },
  ]

  it('answers a yes or no left unanswered no, as the dialog starts it', () => {
    expect(updateAnswers([{ name: 'urgent', kind: 'boolean', label: 'Urgent', required: false }], {}, {}, 'en').values).toEqual({ urgent: false })
  })

  it('gives the answers of the inputs that show, a default where there is no answer', () => {
    expect(updateAnswers(inputs, { reason: 'late', checks: ['Backup made'] }, {}, 'en')).toEqual({ values: { reason: 'late', hours: null, plan: 'pro', checks: ['Backup made'] }, errors: [] })
  })

  it('refuses what the dialog refuses', () => {
    expect(updateAnswers(inputs, { reason: 'too long', hours: 1.5, plan: 'free', extra: 1 }, {}, 'en').errors).toEqual([
      { input: 'extra', message: 'extra is no input of this action' },
      { input: 'reason', label: 'Reason', message: 'Reason takes at most 5 characters' },
      { input: 'hours', label: 'Hours', message: 'Hours takes a whole number' },
      { input: 'note', label: 'Note', message: 'Note is required' },
      { input: 'checks', label: 'Checks', message: 'Tick every box of Checks' },
    ])
    expect(updateAnswers(inputs, { reason: 'late', plan: 'gold', checks: ['Backup made'] }, {}, 'en').errors).toEqual([{ input: 'plan', label: 'Plan', message: 'Plan takes one of its choices' }])
  })
})

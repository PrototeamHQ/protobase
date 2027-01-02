import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { toPatchValue } from '../live/field-values'
import { setAppLocale } from '../locale/active-locale'
import { createBody, initialDraft, numberDefault, openedDraft } from './create/create-values'
import { answeredValues, startingAnswers } from './pages/action-inputs/input-answers'
import { editBody, startingDraft } from './pages/blocks/form-draft'
import { choicesFilter, formValueOf } from './relation-choices'
import { asInput } from './use-record-editor'

const samples = resource('samples').table('samples').fields({ id: f.integer().readOnly(), level: f.decimal({ precision: 20, scale: 6 }).default('0.125') }).primaryKey((r) => r.id).toModel()
const level = samples.fields.level!

// `1.234` typed in Dutch is over a thousand, so a stored one must not stand in an editor as it is
describe('a decimal an editor opens with, in Dutch', () => {
  beforeAll(() => setAppLocale('nl'))
  afterAll(() => setAppLocale(undefined))

  it('is the stored one on a record page', () => {
    expect(asInput(level, '1.234')).toBe('1,234')
    expect(toPatchValue(level, asInput(level, '1.234'))).toBe('1.234')
  })

  it('is the stored one, or its default, in a form on a page', () => {
    const stored = { id: 1, level: '1.234' }
    const draft = startingDraft(samples, ['level'], stored)
    expect(draft).toEqual({ level: '1,234' })
    expect(editBody(samples, draft, stored)).toEqual({})
    expect(editBody(samples, { level: '1,235' }, stored)).toEqual({ level: '1.235' })
    expect(createBody(samples, {}, startingDraft(samples, ['level'], undefined))).toEqual({ level: '0.125' })
  })

  it('is the one the address gives a new record, and its default as the empty input shows it', () => {
    const draft = initialDraft(samples, ['level'], { level: '1.234' })
    expect(draft).toEqual({ level: '1,234' })
    expect(createBody(samples, {}, draft)).toEqual({ level: '1.234' })
    expect(numberDefault(level)).toBe('0,125')
  })

  it('is the answer a form opened again was saved with', () => {
    const draft = openedDraft(samples, { level: '1.234' })
    expect(draft).toEqual({ level: '1,234' })
    expect(createBody(samples, {}, draft)).toEqual({ level: '1.234' })
    expect(createBody(samples, {}, { level: '1,235' })).toEqual({ level: '1.235' })
  })

  it('is read by the filter of a picker beside it as the API writes it', () => {
    const choices = { filter: 'rated >= {{@form.level}}' }
    for (const held of [asInput(level, '1.234'), '1,234']) expect(choicesFilter(choices, formValueOf(samples, () => held)).filter).toBe('rated >= 1.234')
  })

  it("is an action's default", () => {
    const inputs = [{ name: 'dose', label: 'Dose', kind: 'decimal' as const, required: false, default: 1.234 }]
    expect(startingAnswers(inputs)).toEqual({ dose: '1,234' })
    expect(answeredValues(inputs, startingAnswers(inputs)).values).toEqual({ dose: '1.234' })
  })
})

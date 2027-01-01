import { describe, expect, it } from 'vitest'
import { checkAnswers } from './modules/forms/form/check-answers'
import { choicesIn, choicesProblem } from './modules/forms/form/choices'
import { questionKey, slugOf } from './modules/forms/form/names'
import type { Question } from './modules/forms/form/question'
import { questionModels } from './modules/forms/form/question-fields'

const reading: Question = { key: 'co_ppm', label: 'CO (ppm)', help: 'As the meter shows it', type: 'number', required: true }
const result: Question = { key: 'result', label: 'Result', type: 'choice', required: false, choices: ['Pass', 'Fail'] }
const safe: Question = { key: 'safe', label: 'Left safe', type: 'yes_no', required: false }
const day: Question = { key: 'day', label: 'Measured on', type: 'date', required: false }
const notes: Question = { key: 'notes', label: 'Notes', type: 'long_text', required: false }
const questions = [reading, result, safe, day, notes]

describe('the names of a form', () => {
  it('makes an address from its name, without accents and signs', () => {
    expect(slugOf('CO reading')).toBe('co-reading')
    expect(slugOf('  Één vraag, a.u.b.! ')).toBe('een-vraag-a-u-b')
    expect(slugOf('測量')).toBe('')
  })

  it('makes a key from a label, another than those taken and those a record keeps for itself', () => {
    expect(questionKey('CO (ppm)', [])).toBe('co_ppm')
    expect(questionKey('CO (ppm)', ['co_ppm', 'co_ppm_2'])).toBe('co_ppm_3')
    expect(questionKey('ID', [])).toBe('id_2')
    expect(questionKey('2nd reading', [])).toBe('question_2nd_reading')
    expect(questionKey('測量', [])).toBe('question')
  })
})

describe('the choices of a question', () => {
  it('reads one per line', () => {
    expect(choicesIn(' Pass \n\nFail\n')).toEqual(['Pass', 'Fail'])
  })

  it('belong to a choice, which needs them, each once', () => {
    expect(choicesProblem('choice', 'Pass\nFail')).toBeUndefined()
    expect(choicesProblem('number', undefined)).toBeUndefined()
    expect(choicesProblem('choice', ' \n')).toBe('Give the choices, one per line')
    expect(choicesProblem('choice', 'Pass\nPass')).toBe('"Pass" is there twice')
    expect(choicesProblem('choice', `Pass\n${'x'.repeat(501)}`)).toContain('is longer than 500 characters')
    expect(choicesProblem('number', 'Pass')).toBe('Only a question of the type Choice has choices')
  })
})

describe('the answers of a form', () => {
  const problem = (answers: unknown) => {
    try {
      checkAnswers(questions, answers)
    } catch (error) {
      const { field, message, path } = error as { field: string; message: string; path?: unknown }
      return { field, message, path }
    }
    return undefined
  }

  it('keeps those given, as their question takes them', () => {
    expect(checkAnswers(questions, { co_ppm: '9.5', result: 'Pass', safe: false, day: '2027-01-01', notes: '' })).toEqual({ co_ppm: '9.5', result: 'Pass', safe: false, day: '2027-01-01' })
  })

  it('refuses one missing, one that does not fit and one nobody asked, naming its question', () => {
    expect(problem({})).toEqual({ field: 'answers', message: '"CO (ppm)" needs an answer', path: ['co_ppm'] })
    expect(problem({ co_ppm: 'high' })).toMatchObject({ field: 'answers', path: ['co_ppm'] })
    expect(problem({ co_ppm: '9', result: 'Maybe' })).toMatchObject({ path: ['result'] })
    expect(problem({ co_ppm: '9', colour: 'red' })).toMatchObject({ path: ['colour'], message: 'This form does not ask "colour"' })
    expect(problem({ co_ppm: '9', ...JSON.parse('{"constructor":"x"}') })).toMatchObject({ path: ['constructor'] })
    expect(checkAnswers([reading, { key: 'constructor', label: 'Constructor', type: 'text', required: false }], { co_ppm: '9' })).toEqual({ co_ppm: '9' })
    expect(problem('9')).toMatchObject({ field: 'answers', path: undefined })
  })
})

describe('the form as it is drawn', () => {
  it('has a field per question, with its label and help', () => {
    const { resource, view } = questionModels('co-reading', questions)
    expect(Object.values(resource.fields).filter(({ readOnly }) => !readOnly).map(({ name, type, nullable }) => [name, type, nullable])).toEqual([
      ['co_ppm', 'decimal', false], ['result', 'enum', true], ['safe', 'boolean', true], ['day', 'date', true], ['notes', 'text', true],
    ])
    expect(view.fields).toMatchObject({ co_ppm: { label: 'CO (ppm)', help: 'As the meter shows it' }, result: { valueLabels: { Pass: 'Pass', Fail: 'Fail' } }, notes: { multiline: true } })
  })
})

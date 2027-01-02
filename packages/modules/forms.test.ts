import { describe, expect, it, vi } from 'vitest'
import { FieldIssue } from '@protobase/schema'
import { formSubmissionsView } from './modules/forms/config/form_submissions/ui'
import { checkAbout } from './modules/forms/form/about'
import { checkAnswers } from './modules/forms/form/check-answers'
import { choicesIn, choicesProblem } from './modules/forms/form/choices'
import { questionKey, slugOf } from './modules/forms/form/names'
import { publicProblem } from './modules/forms/form/public-problem'
import type { Question } from './modules/forms/form/question'
import { questionModels } from './modules/forms/form/question-fields'
import { takeFiles } from './modules/forms/form/take-files'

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

describe('the answers of a form saved unfinished', () => {
  it('may miss a required one, but hold none that does not fit', () => {
    expect(checkAnswers(questions, { result: 'Pass' }, { draft: true })).toEqual({ result: 'Pass' })
    expect(() => checkAnswers(questions, { co_ppm: 'high' }, { draft: true })).toThrow()
  })
})

describe('the records of a form', () => {
  it('are named only by someone signed in, whatever a visitor may read', async () => {
    const records = [{ resource: 'jobs', key: '1' }]
    const canRead = async () => true
    expect(await checkAbout(records, 'jobs', { canRead, session: { user: { id: 'tim' } } })).toEqual(records)
    const visitor = { canRead, session: { user: { id: '' }, anonymous: true as const } }
    await expect(checkAbout(records, 'jobs', visitor)).rejects.toThrow('Only people who sign in can fill in a form about a record')
    expect(await checkAbout([], null, visitor)).toEqual([])
  })
})

describe('the files of a form', () => {
  const meter: Question = { key: 'meter', label: 'Old meter', type: 'photo', required: true }
  const signed: Question = { key: 'signed', label: 'Signed by', type: 'signature', required: false }
  const report: Question = { key: 'report', label: 'Report', type: 'file', required: false }

  it('are taken from what was uploaded for their question, with their names', async () => {
    const takeFile = vi.fn(async (value: unknown) => `private:main/${value}.jpg?name=My+meter.jpg&size=12`)
    expect(await takeFiles('swap', [reading, meter, signed, report], { co_ppm: '9', meter: 'a', report: 'b' }, { takeFile })).toEqual({
      co_ppm: '9',
      meter: { file: 'private:main/a.jpg?name=My+meter.jpg&size=12', name: 'My meter.jpg' },
      report: { file: 'private:main/b.jpg?name=My+meter.jpg&size=12', name: 'My meter.jpg' },
    })
    expect(takeFile.mock.calls).toEqual([['a', { form: 'swap', field: 'answers', path: ['meter'], accept: ['image/*'] }], ['b', { form: 'swap', field: 'answers', path: ['report'] }]])
    await expect(takeFiles('swap', [meter], { meter: 'x' }, { takeFile: async () => { throw new FieldIssue('answers', 'Not uploaded', ['meter']) } })).rejects.toThrow('Not uploaded')
  })

  it('stay as they are when they are given again', async () => {
    const stored = { meter: { file: 'private:main/a.png?name=a.png', name: 'a.png' } }
    const takeFile = vi.fn(async () => 'private:main/b.png?name=b.png')
    expect(await takeFiles('swap', [meter], { meter: stored.meter.file }, { stored, takeFile })).toEqual(stored)
    expect(takeFile).not.toHaveBeenCalled()
    expect(await takeFiles('swap', [meter], { meter: 'ticket' }, { stored, takeFile })).toEqual({ meter: { file: 'private:main/b.png?name=b.png', name: 'b.png' } })
  })

  it('are drawn by the camera, the picker and the signature pad, and belong to no public form', () => {
    const { resource } = questionModels('swap', [meter, signed, report])
    expect(resource.fields).toMatchObject({ meter: { nullable: false, file: { capture: 'environment' } }, signed: { nullable: true, file: { signature: true } }, report: { file: { accept: [] } } })
    expect(publicProblem([reading, signed])).toContain('"Signed by" asks for one')
    expect(publicProblem([reading])).toBeUndefined()
  })
})

describe('the form as it is drawn', () => {
  it('has a field per question, with its label and help', () => {
    const { resource, view } = questionModels('co-reading', questions)
    expect([resource.name, view.resource]).toEqual(['form:co-reading', 'form:co-reading'])
    expect(Object.values(resource.fields).filter(({ readOnly }) => !readOnly).map(({ name, type, nullable }) => [name, type, nullable])).toEqual([
      ['co_ppm', 'decimal', false], ['result', 'enum', true], ['safe', 'boolean', true], ['day', 'date', true], ['notes', 'text', true],
    ])
    expect(view.fields).toMatchObject({ co_ppm: { label: 'CO (ppm)', help: 'As the meter shows it' }, result: { valueLabels: { Pass: 'Pass', Fail: 'Fail' } }, notes: { multiline: true } })
  })
})

describe('the page of a filled-in form', () => {
  it('shows its answers once, with a column for files only where it has any', () => {
    const answers = formSubmissionsView.toModel().layout.flatMap((item) => (item.kind === 'related' && item.title === 'Answers' ? [[item.when, item.columns]] : []))
    expect(answers).toEqual([['has_files = false', ['label', 'answer']], ['has_files = true', ['label', 'answer', 'file']]])
  })
})

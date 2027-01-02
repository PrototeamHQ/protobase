import { describe, expect, it, vi } from 'vitest'
import { Banner, Box, createPageProblems, evaluateCondition, FieldInput, formPage, Link, parseCondition, Row, Section, Show, Text, type LayoutNode } from '@protobase/layout'
import { FieldIssue } from '@protobase/schema'
import { formSubmissionsView } from './modules/forms/config/form_submissions/ui'
import { checkAbout } from './modules/forms/form/about'
import { checkAnswers } from './modules/forms/form/check-answers'
import { choicesIn, choicesProblem } from './modules/forms/form/choices'
import { formLayout } from './modules/forms/form/form-layout'
import { guidanceOf, type WrittenGuidance } from './modules/forms/form/guidance'
import { questionKey, slugOf } from './modules/forms/form/names'
import { publicProblem } from './modules/forms/form/public-problem'
import type { Question } from './modules/forms/form/question'
import { questionModels } from './modules/forms/form/question-fields'
import { neverShown, shownWhen } from './modules/forms/form/shown-when'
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

describe('a question that shows only for some answers', () => {
  const again: Question = { key: 'again', label: 'Second reading', type: 'number', required: true, shown_when: { question: 'result', answers: ['Fail', 'Say "no"'] } }
  const unsafe: Question = { key: 'unsafe', label: 'Left unsafe', help: 'The gas is off', type: 'section', required: false, shown_when: { question: 'safe', answers: [false] } }
  const why: Question = { key: 'why', label: 'Why', type: 'choice', required: true, choices: ['Part missing', 'Refused'] }
  const part: Question = { key: 'part', label: 'Which part', type: 'text', required: true, shown_when: { question: 'why', answers: ['Part missing'] } }
  const closing: Question = { key: 'closing', label: 'To finish', type: 'section', required: false }
  const note: Question = { key: 'note', label: 'Note', type: 'text', required: false, shown_when: { question: 'part_known', answers: [true] } }
  const known: Question = { key: 'part_known', label: 'Known', type: 'yes_no', required: false, shown_when: { question: 'why', answers: ['Part missing'] } }
  const all = [result, again, safe, unsafe, why, part, known, closing, note]
  const missing = (answers: object) => {
    try {
      checkAnswers(all, answers)
      return
    } catch (error) {
      return (error as FieldIssue).message
    }
  }

  it('needs an answer only while it shows, and takes none while it does not', () => {
    expect(missing({ result: 'Pass' })).toBeUndefined()
    expect(missing({ result: 'Fail' })).toBe('"Second reading" needs an answer')
    expect(missing({ result: 'Pass', again: '4' })).toBe('"Second reading" is not asked with these answers')
    expect(missing({ safe: true })).toBeUndefined()
    // A section shows or hides its questions, and so do the questions they hang on
    expect(missing({ safe: false })).toBe('"Why" needs an answer')
    expect(missing({ safe: false, why: 'Refused' })).toBeUndefined()
    expect(missing({ safe: false, why: 'Part missing' })).toBe('"Which part" needs an answer')
    expect(missing({ note: 'x' })).toBe('"Note" is not asked with these answers')
    expect(missing({ unsafe: 'x' })).toBe('This form does not ask "unsafe"')
  })

  it('is laid out under its section, each with its condition', () => {
    const layout = formLayout(all)
    const isUnsafe = '@form.safe = false'
    const missingPart = '@form.why = "Part missing"'
    expect(formPage(layout)).toEqual(formPage([
      FieldInput({ source: 'result' }),
      Show({ when: '@form.result = "Fail" OR @form.result = "Say \\"no\\""', children: FieldInput({ source: 'again' }) }),
      FieldInput({ source: 'safe' }),
      Show({ when: isUnsafe, children: Section({ title: 'Left unsafe', help: 'The gas is off', columns: 1, children: [
        FieldInput({ source: 'why' }),
        Show({ when: missingPart, children: FieldInput({ source: 'part' }) }),
        Show({ when: missingPart, children: FieldInput({ source: 'part_known' }) }),
      ] }) }),
      Section({ title: 'To finish', columns: 1, children: [Show({ when: '@form.part_known = true', children: FieldInput({ source: 'note' }) })] }),
    ]))
    expect(createPageProblems(formPage(layout))).toEqual([])
    expect(Object.keys(questionModels('co', all).view.fields)).not.toContain('unsafe')
  })

  it('takes as much room in a long chain as anywhere else', () => {
    const chain = (length: number): Question[] => Array.from({ length }, (_, index) => ({
      key: `q${index}`, label: 'Next', type: 'choice', required: true, choices: ['More', 'Again', 'Stop'], ...(index > 0 && { shown_when: { question: `q${index - 1}`, answers: ['More', 'Again'] } }),
    }))
    const sizeOf = (length: number) => JSON.stringify(formLayout(chain(length))).length
    expect(sizeOf(400) / sizeOf(200)).toBeLessThan(2.1)
    expect(neverShown(chain(400))).toBeUndefined()
    const answers = Object.fromEntries(chain(400).map(({ key }) => [key, 'Again']))
    expect(checkAnswers(chain(400), answers)).toEqual(answers)
    // The first one's answer hides all the others
    expect(checkAnswers(chain(400), { q0: 'Stop' })).toEqual({ q0: 'Stop' })
    expect(() => checkAnswers(chain(400), { ...answers, q0: 'Stop' })).toThrow('is not asked with these answers')
  })

  it('is found when no answers can show it', () => {
    expect(neverShown(all)).toBeUndefined()
    const after = (answers: Array<string | boolean>, question = 'safe') => ({ shown_when: { question, answers } })
    // In a section for a No, only after a Yes to the same
    expect(neverShown([result, safe, unsafe, { ...why, ...after([true]) }])).toMatchObject({ key: 'why' })
    // And through the question it is asked after
    expect(neverShown([result, safe, { ...known, ...after([false]) }, { ...unsafe, ...after([true]) }, { ...note, ...after([true], 'part_known') }])).toMatchObject({ key: 'note' })
    // One answer they share is enough
    expect(neverShown([result, { ...unsafe, ...after(['Pass', 'Fail'], 'result') }, { ...again, ...after(['Fail'], 'result') }])).toBeUndefined()
  })

  it('is published for answers a question above it can have', () => {
    const when = (asked: Question | undefined, answers: string, above = [result, safe, reading]) => shownWhen('Why', asked, answers, above)
    expect(when(result, ' Fail \n\nPass')).toEqual({ question: 'result', answers: ['Fail', 'Pass'] })
    expect(when(safe, 'no')).toEqual({ question: 'safe', answers: [false] })
    expect(() => when(result, 'Maybe')).toThrow('"Why" shows only for some answers, and "Maybe" is no answer to "Result"')
    expect(() => when(safe, 'constructor')).toThrow('"constructor" is no answer')
    expect(() => when(reading, '9')).toThrow('"CO (ppm)" is no choice and no yes or no')
    for (const asked of [undefined, why]) expect(() => when(asked, 'Refused')).toThrow('has to stand above it')
  })
})

describe('the guidance of a question', () => {
  const written = (given: Partial<WrittenGuidance>): WrittenGuidance => ({ above: null, below: null, answers: null, message: 'Measure again', document: null, document_label: null, phone: null, phone_label: null, ...given })
  const manual = 'private:main/a.pdf?name=CO+manual.PDF&size=9'

  it('is published for what its question can be answered with', () => {
    expect(guidanceOf(reading, written({ above: '9.500000', below: '-3' }))).toEqual({ above: '9.5', below: '-3', message: 'Measure again' })
    expect(guidanceOf(reading, written({ above: '100.000000', below: '10' }))).toEqual({ above: '100', below: '10', message: 'Measure again' })
    expect(guidanceOf(result, written({ answers: 'Fail' }))).toEqual({ answers: ['Fail'], message: 'Measure again' })
    expect(guidanceOf(safe, written({ answers: 'No' }))).toEqual({ answers: [false], message: 'Measure again' })
    expect(() => guidanceOf(result, written({ above: '0' }))).toThrow('The guidance of "Result" shows above or below a number, and the question does not take one')
    expect(() => guidanceOf(reading, written({ answers: '9' }))).toThrow('The guidance of "CO (ppm)" shows for some answers, and "CO (ppm)" is no choice and no yes or no')
    expect(() => guidanceOf(result, written({ answers: 'Maybe' }))).toThrow('and "Maybe" is no answer to "Result"')
  })

  it('tells an answer from a limit by every digit both have', () => {
    const guided: Question = { ...reading, guidance: [guidanceOf(reading, written({ above: '10000000000.000001', below: '-0.500000' }))] }
    const [, shown] = (formLayout([guided]) as LayoutNode).children as LayoutNode[]
    const parsed = parseCondition(String(shown!.props.when))
    const shows = (answer: string) => parsed.ok && evaluateCondition(parsed, { '@form.co_ppm': answer })
    expect(['10000000000.000002', '10000000000.000001', '10000000000', '-0.5', '-0.500001', ''].map(shows)).toEqual([true, false, false, false, true, false])
  })

  it('names its buttons after the PDF and the number unless it says otherwise', () => {
    expect(guidanceOf(reading, written({ above: '9', document: manual, phone: '+31 20 123' }))).toMatchObject({ document: { file: manual, label: 'CO manual' }, call: { phone: '+31 20 123', label: '+31 20 123' } })
    expect(guidanceOf(reading, written({ above: '9', document: manual, document_label: 'Steps', phone: '112', phone_label: 'On call' }))).toMatchObject({ document: { label: 'Steps' }, call: { label: 'On call' } })
  })

  it('shows under its question while the answer is one it is for', () => {
    const guided: Question = { ...reading, guidance: [{ above: '9', below: '0', message: 'Measure again', document: { file: manual, label: 'Steps' }, call: { phone: '+31 (20) 123', label: 'On call' } }] }
    const warned: Question = { ...result, guidance: [{ answers: ['Fail'], message: 'Shut it off' }], shown_when: { question: 'safe', answers: [false] } }
    const text = (children: string) => Text({ className: 'whitespace-pre-line', children })
    const button = (to: { href: string; newTab?: boolean }, children: string) => Box({ children: Link({ ...to, variant: 'secondary', className: 'max-sm:min-h-11', children }) })
    const call = button({ href: 'tel:+3120123' }, 'On call')
    const drawn = (pdf: ReturnType<typeof Box>[]) => formPage([
      FieldInput({ source: 'co_ppm' }),
      Show({ when: '@form.co_ppm > 9 OR @form.co_ppm < 0', children: Banner({ tone: 'warning', children: [text('Measure again'), Row({ className: 'mt-2 flex-wrap gap-2', children: [...pdf, call] })] }) }),
      FieldInput({ source: 'safe' }),
      Show({ when: '@form.safe = false', children: [FieldInput({ source: 'result' }), Show({ when: '@form.result = "Fail"', children: Banner({ tone: 'warning', children: [text('Shut it off')] }) })] }),
    ])
    const layout = formPage(formLayout([guided, safe, warned], new Map([[manual, '/api/files/a.pdf']])))
    expect(layout).toEqual(drawn([button({ href: '/api/files/a.pdf', newTab: true }, 'Steps')]))
    expect(createPageProblems(layout)).toEqual([])
    // Without a place its file is served from, it has no button for it
    expect(formPage(formLayout([guided, safe, warned]))).toEqual(drawn([]))
  })
})

describe('a form with guidance as a page draws it', () => {
  const questions: Question[] = [
    {
      key: 'co_ppm', label: 'CO (ppm)', type: 'number', required: true,
      guidance: [{
        above: '9',
        message: 'Measure again after ten minutes.\nStill above 9? Call your supervisor before you leave.',
        document: { file: 'co-steps', label: 'What to do at high CO' },
        call: { phone: '+31 20 123 4567', label: 'Call who is on duty' },
      }],
    },
    { key: 'seal', label: 'Seal', type: 'choice', required: false, choices: ['Whole', 'Broken'], guidance: [{ answers: ['Broken'], message: 'Replace the seal.' }] },
    { key: 'safe', label: 'Left safe', type: 'yes_no', required: false, guidance: [{ answers: [false], message: 'Close the valve before you leave.' }] },
  ]

  // The story of the form's page draws this file, so what it shows is what the module makes
  it('is what its story shows', async () => {
    const { resource, view } = questionModels('co-reading', questions)
    const createPage = formPage(formLayout(questions, new Map([['co-steps', '/api/files/co-steps.pdf']])))
    const form = { fields: questions.map(({ key }) => key), resource, view: { ...view, createPage } }
    await expect(`${JSON.stringify(form, null, 2)}\n`).toMatchFileSnapshot('../ui/src/forms/testing/guidance-form.json')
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

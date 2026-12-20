import { describe, expect, it } from 'vitest'
import { Row, Text } from './elements'
import { Link, Page } from './blocks'
import { structureProblems } from './check-structure'
import { Input } from './form-inputs'
import { AnswerAgain, Answered, Form } from './page-form'
import { pageFormProblems } from './page-form-check'

const check = (props: Partial<Parameters<typeof Form>[0]>) => pageFormProblems(Form({ submit: 'Add variable', call: 'set-variable', again: true, children: [Input({ name: 'name', label: 'NAME' })], ...props }), { stack: [] }, { models: {}, functions: new Set(['set-variable']) })

describe('a form that stays for the next entry', () => {
  it('calls and starts afresh', () => {
    expect(check({})).toEqual([])
  })

  it('goes nowhere and shows no answer', () => {
    const refused = 'again stays for the next entry, so it takes no go, openMade or <Answered>'
    expect(check({ go: '/done' })).toContain(refused)
    expect(check({ children: [Input({ name: 'name', label: 'NAME' }), Answered({ children: Text({ children: 'Saved' }) })] })).toContain(refused)
  })
})

describe('a button that starts the form again', () => {
  const page = (children: Parameters<typeof Page>[0]['children']) => structureProblems(Page({ title: 'Users', children }))
  const refused = "<AnswerAgain> sits only in a <Form>'s <Answered>, whose form it starts again"

  it('sits in its Answered, beside its links', () => {
    const form = Form({ submit: 'Add user', call: 'add-user', children: [Input({ name: 'email', label: 'Email' }), Answered({ children: Row({ children: [Link({ to: { kind: 'home' }, children: 'Back to the app' }), AnswerAgain({ label: 'Add another user' })] }) })] })
    expect(page(form).filter((problem) => problem.includes('AnswerAgain'))).toEqual([])
  })

  it('is refused anywhere else', () => {
    expect(page(AnswerAgain({ label: 'Add another user' })).some((problem) => problem.includes(refused))).toBe(true)
    expect(page(Form({ submit: 'Add user', call: 'add-user', children: [Input({ name: 'email', label: 'Email' }), AnswerAgain({ label: 'Again' })] })).some((problem) => problem.includes(refused))).toBe(true)
  })
})

describe('a form that closes back to its Open', () => {
  it('goes nowhere else and shows no answer', () => {
    const refused = 'closes goes back to its Open once sent, so it takes no go, openMade, again or <Answered>'
    expect(check({ again: undefined, closes: 'address' })).toEqual([])
    expect(check({ closes: 'address' })).toContain(refused)
    expect(check({ again: undefined, closes: 'address', go: '/done' })).toContain(refused)
  })
})

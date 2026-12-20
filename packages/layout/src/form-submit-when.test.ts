import { describe, expect, it } from 'vitest'
import { Input } from './form-inputs'
import { Form } from './page-form'
import { pageFormProblems } from './page-form-check'

const check = (when: string) => pageFormProblems(Form({ submit: 'Add user', call: 'add-user', submitWhen: [{ when, submit: 'Add yourself' }], children: Input({ name: 'myself', type: 'checkbox', label: 'Add yourself' }) }), { stack: [] }, { models: {}, functions: new Set(['add-user']) })

describe("a page form's button words", () => {
  it('read its own inputs', () => {
    expect(check('@form.myself = true')).toEqual([])
  })

  it('refuse a name that is no input of it, and no condition', () => {
    expect(check('@form.self = true')).toEqual(['submitWhen 1: "@form.self" is no input of the form; its button\'s words read @form.<input>'])
    expect(check('status = ')[0]).toMatch(/submitWhen 1: not a valid condition/)
  })
})

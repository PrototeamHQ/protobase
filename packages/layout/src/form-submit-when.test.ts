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

describe('an input held to another value', () => {
  const held = (when: string) =>
    pageFormProblems(Form({ submit: 'Add user', call: 'add-user', children: [Input({ name: 'myself', type: 'checkbox', label: 'Add yourself' }), Input({ name: 'email', label: 'Email', held: { when, value: 'me@example.test' } })] }), { stack: [] }, { models: {}, functions: new Set(['add-user']) })
  it('takes a condition over the form, and its value as a slot', async () => {
    const { pageProblems } = await import('./check-page')
    const { Page } = await import('./blocks')
    const tree = (when: string) => Page({ title: 'x', children: Form({ submit: 'Add user', call: 'add-user', children: [Input({ name: 'myself', type: 'checkbox', label: 'Add yourself' }), Input({ name: 'email', label: 'Email', held: { when, value: '{{@form.myself}}' } })] }) })
    const problems = (when: string) => pageProblems({ name: 'x', title: 'x', tree: tree(when) }, { models: {}, actions: () => new Set(), functions: new Set(['add-user']) })
    expect(held('@form.myself = true')).toEqual([])
    expect(problems('@form.myself = true')).toEqual([])
    expect(problems('@form.self = true').join('\n')).toMatch(/held: .*no input of the form is named "self"/)
    expect(problems('myself =').join('\n')).toMatch(/held: not a valid condition/)
  })
})

describe("an input's typed help", () => {
  it('reads the form as it is typed, and nothing it does not have', async () => {
    const { pageProblems } = await import('./check-page')
    const { Page } = await import('./blocks')
    const { FunctionData } = await import('./form-inputs')
    const tree = (typedHelp: string) => Page({ title: 'x', children: Form({ submit: 'Create', call: 'create-app', children: [FunctionData({ name: 'slug', function: 'app-slug', query: { name: '{{@form.name}}' } }), Input({ name: 'name', label: 'Name', typedHelp })] }) })
    const problems = (typedHelp: string) => pageProblems({ name: 'x', title: 'x', tree: tree(typedHelp) }, { models: {}, actions: () => new Set(), functions: new Set(['create-app', 'app-slug']) })
    expect(problems('Its address: {{@data.slug.slug}}')).toEqual([])
    expect(problems('Its address: {{@data.address.slug}}').join('\n')).toMatch(/typedHelp: .*no <FunctionData> or input of the form is named "address"/)
  })
})

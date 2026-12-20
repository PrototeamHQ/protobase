import { describe, expect, it } from 'vitest'
import { Page } from './blocks'
import { pageProblems } from './check-page'
import { FunctionData, Input } from './form-inputs'
import { Form } from './page-form'
import type { LayoutChildren } from './node'

const tree = (form: Partial<Parameters<typeof Form>[0]>, children: LayoutChildren) => Page({ title: 'x', children: Form({ submit: 'Add user', call: 'add-user', ...form, children }) })
const problems = (form: Partial<Parameters<typeof Form>[0]>, children: LayoutChildren = Input({ name: 'myself', type: 'checkbox', label: 'Add yourself' })) =>
  pageProblems({ name: 'x', title: 'x', tree: tree(form, children) }, { models: {}, actions: () => new Set(), functions: new Set(['add-user', 'app-slug']) })

describe("a page form's button", () => {
  it('words itself by lines over its own answers and its state', () => {
    expect(problems({ submit: [{ when: '@form.sending', text: 'Adding…' }, { when: '@form.myself = true', text: 'Add yourself' }, { text: 'Add user' }] })).toEqual([])
  })

  it('refuses a line over a name that is no input of it, nor any state, and no condition', () => {
    expect(problems({ submit: [{ when: '@form.self = true', text: 'Add yourself' }, { text: 'Add user' }] }).join('\n')).toMatch(/submit 1: "@form.self": no input of the form is named "self"; did you mean myself\?/)
    expect(problems({ submit: [{ when: 'status = ', text: 'x' }] }).join('\n')).toMatch(/submit 1: not a valid condition/)
  })

  it('is held by a condition over its state, and refuses a mistyped one', () => {
    expect(problems({ submitDisabled: 'NOT @form.valid' })).toEqual([])
    expect(problems({ submitDisabled: 'NOT @form.filed' }).join('\n')).toMatch(/submitDisabled: "@form.filed": no input of the form is named "filed"; did you mean filled\?/)
  })
})

describe("a form's state over its inputs' answers", () => {
  it('reads whether a secret holds text, never the text, and whether every input it shows is answered', () => {
    const inputs = [Input({ name: 'base', label: 'Base' }), Input({ name: 'token', label: 'Token', type: 'secret' })]
    expect(problems({ submitDisabled: 'NOT (@form.valid AND @form.has.base AND @form.has.token)' }, inputs)).toEqual([])
    expect(problems({ submitDisabled: 'NOT @form.answered' }, inputs)).toEqual([])
    expect(problems({ submitDisabled: 'NOT @form.has.tokn' }, inputs).join('\n')).toMatch(/no input of the form is named "tokn"; did you mean token\?/)
    expect(problems({ submitDisabled: '@form.token:*' }, inputs).join('\n')).toMatch(/secret/)
  })
})

describe("an Answered part's focus", () => {
  it('moves by a condition over what was answered, checked as any', async () => {
    const { Answered } = await import('./page-form')
    const answered = (focus: string) => [Input({ name: 'myself', type: 'checkbox', label: 'Add yourself' }), Answered({ title: 'Added', focus, children: 'Done' })]
    expect(problems({}, answered('@data.answer.self = true'))).toEqual([])
    expect(problems({}, answered('@data.answr.self = true')).join('\n')).toMatch(/focus: .*"answr"/)
  })
})

describe('an input held to another value', () => {
  const email = (props: Partial<Parameters<typeof Input>[0]>) => [Input({ name: 'myself', type: 'checkbox', label: 'Add yourself' }), Input({ name: 'email', label: 'Email', ...props })]
  it('takes a condition over the form, and its value as a slot', () => {
    expect(problems({}, email({ disabled: '@form.myself = true', value: [{ when: '@form.myself = true', text: '{{@form.myself}}' }] }))).toEqual([])
    expect(problems({}, email({ disabled: '@form.self = true' })).join('\n')).toMatch(/disabled: .*no input of the form is named "self"/)
    expect(problems({}, email({ value: [{ when: '@form.self = true', text: 'x' }] })).join('\n')).toMatch(/value 1: .*no input of the form is named "self"/)
    expect(problems({}, email({ disabled: 'myself =' })).join('\n')).toMatch(/disabled: not a valid condition/)
  })
})

describe("an input's help by lines", () => {
  it('reads the form as it is typed, and nothing it does not have', () => {
    const named = (help: string) => [FunctionData({ name: 'slug', function: 'app-slug', query: { name: '{{@form.name}}' } }), Input({ name: 'name', label: 'Name', help: [{ when: '@form.name:*', text: help }, { text: 'A name' }] })]
    expect(problems({}, named('Its address: {{@data.slug.slug}}'))).toEqual([])
    expect(problems({}, named('Its address: {{@data.address.slug}}')).join('\n')).toMatch(/help: .*no <FunctionData> or input of the form is named "address"/)
    expect(problems({}, [Input({ name: 'name', label: 'Name', help: [{ when: '@form.nme:*', text: 'x' }] })]).join('\n')).toMatch(/help 1: .*no input of the form is named "nme"/)
  })
})

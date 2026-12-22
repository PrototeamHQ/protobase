import { describe, expect, it } from 'vitest'
import { Show } from './blocks'
import { ChoiceButton, Input } from './form-inputs'
import { Dialog, dialogProblems } from './dialog'
import { Form } from './page-form'
import { pageFormProblems } from './page-form-check'
import { pathFindings } from './check-paths'

const check = (children: Parameters<typeof Form>[0]['children']) => pageFormProblems(Form({ submit: 'Save', call: 'save', children }), { stack: [] }, { models: {}, functions: new Set(['save']) })
const refused = 'two inputs are named "name" where both can show; @form.name reads one, so ask for it once, or in different branches of a <Show> or <Switch>'

describe("a page Form's input names", () => {
  it('refuses two inputs of one name that draw together, as a dialog does', () => {
    expect(check([Input({ name: 'name', label: 'Name' }), Input({ name: 'name', label: 'Name again' })])).toContain(refused)
  })

  it('takes one of a name in each branch, as only one draws', () => {
    expect(check([Show({ when: '@form.kind = "a"', children: Input({ name: 'name', label: 'Name' }), fallback: Input({ name: 'name', label: 'Other name' }) }), Input({ name: 'kind', label: 'Kind' })])).not.toContain(refused)
  })

  it("knows an input in a Show's fallback as the form's, which its body may send", () => {
    const form = Form({ submit: 'Save', call: 'save', body: { name: '{{@form.name}}' }, children: [Input({ name: 'kind', label: 'Kind' }), Show({ when: '@form.kind = "a"', children: 'Nothing to ask', fallback: Input({ name: 'name', label: 'Name' }) })] })
    expect(pathFindings(form, { stack: [] }, { models: {}, params: new Set(), chosen: new Set() }).problems).toEqual([])
  })

  it('takes ChoiceButtons of one name, each a choice of its answer, in a form and in a dialog', () => {
    const choices = [ChoiceButton({ name: 'plan', value: 'free', label: 'Free' }), ChoiceButton({ name: 'plan', value: 'pro', label: 'Pro' })]
    expect(check(choices).filter((problem) => problem.startsWith('two inputs'))).toEqual([])
    expect(dialogProblems(Dialog({ title: 'Upgrade', children: choices })).filter((problem) => problem.startsWith('two inputs'))).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { Details, Summary } from './details'
import { createPageProblems } from './check-create-page'
import { CreateCount, CreatePage, FieldInput } from './create-page'
import { Dialog, dialogProblems } from './dialog'
import { Input } from './form-inputs'

describe('the names a form keeps', () => {
  it("refuses a CreateCount named as the form's own state", () => {
    const tree = CreatePage({ children: [FieldInput({ source: 'name' }), CreateCount({ name: 'valid', label: 'How many', max: 5 })] })
    expect(createPageProblems(tree).join('\n')).toContain('"valid" is the name of the form\'s own state')
  })

  it('refuses a named Details that takes the name of an answer the address keeps', () => {
    const tree = (keepAnswers: boolean) => CreatePage({ keepAnswers, children: [FieldInput({ source: 'advanced' }), Details({ name: 'advanced', children: Summary({ children: 'More' }) })] })
    expect(createPageProblems(tree(true))).toContain('<Details name="advanced"> takes the name of an answer the address keeps; name it apart')
    expect(createPageProblems(tree(false)).join('\n')).not.toContain('<Details name="advanced">')
  })

  it("refuses a secret input whose own props read a secret's value", () => {
    const tree = Dialog({ title: 'Keys', children: [Input({ name: 'token', label: 'Token', type: 'secret', help: 'Yours is {{@form.token}}' })] })
    expect(dialogProblems(tree).join('\n')).toMatch(/secret/)
  })
})

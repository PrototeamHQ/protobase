import { describe, expect, it } from 'vitest'
import { createPageProblems } from './check-create-page'
import { FieldInput } from './create-page'
import { defaultFormPage, formPage } from './form-page'
import { Fragment } from './jsx-runtime'

describe('a form template as a tree', () => {
  it('asks for its fields one under another without a layout', () => {
    const tree = defaultFormPage(['name', 'email'])
    expect(tree.children).toEqual([FieldInput({ source: 'name' }), FieldInput({ source: 'email' })])
    expect(createPageProblems(tree)).toEqual([])
  })

  it('takes a layout of one element or a fragment of several', () => {
    const fields = [FieldInput({ source: 'name' }), FieldInput({ source: 'email' })]
    expect(formPage(fields[0]!).children).toEqual([fields[0]])
    expect(formPage(Fragment({ children: fields }))).toEqual(defaultFormPage(['name', 'email']))
  })
})

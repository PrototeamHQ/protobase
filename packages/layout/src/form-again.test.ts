import { describe, expect, it } from 'vitest'
import { Text } from './elements'
import { Input } from './form-inputs'
import { Answered, Form } from './page-form'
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

import { describe, expect, it } from 'vitest'
import { dialogFindings } from './check-dialog'
import { Dialog, dialog } from './dialog'
import { models } from './testing/models'
import { Input } from './form-inputs'
import { Action, Page, Show } from './blocks'
import { FunctionData } from './form-inputs'
import { page, type PageActions } from './page'
import { Text } from './elements'
import { isStatePath, statePathProblem } from './state-paths'

const input = { models, actions: () => new Set<string>(), functions: new Set<string>() }

// What the dialog's own build and its checks at startup find
const problems = (children: Parameters<typeof Dialog>[0]['children']) => {
  try {
    return dialogFindings(dialog('test', Dialog({ title: 'Add', children })).toModel(), 'invoices', input).problems
  } catch (error) {
    return [(error as Error).message]
  }
}

describe('state paths', () => {
  it('tells the form’s own state and the app’s from an answer', () => {
    expect(isStatePath('@form.valid')).toBe(true)
    expect(isStatePath('@form.email')).toBe(false)
    expect(isStatePath('@action.merge.running')).toBe(true)
    expect(isStatePath('@read.devices.value.rows')).toBe(true)
    expect(isStatePath('@data.devices')).toBe(false)
  })

  it('says what a state path cannot read', () => {
    expect(statePathProblem('read', ['devices', 'rows'], '@read.devices.rows')).toMatch(/"rows" is not one of loading, refreshing, failed, error, value/)
    expect(statePathProblem('action', ['merge'], '@action.merge')).toMatch(/takes an action's name and one of running/)
    expect(statePathProblem('action', ['merge', 'answer', 'merge', 'merged'], '@action.merge.answer.merge.merged')).toBeUndefined()
    expect(statePathProblem('dialog', ['open'], '@dialog.open')).toBeUndefined()
    expect(statePathProblem('theme', ['light'], '@theme.light')).toMatch(/@theme.dark/)
  })

  it('reads the form’s state in a dialog’s conditions and slots, and refuses a mistyped one', () => {
    expect(problems([Input({ name: 'email', label: 'Email' }), Show({ when: 'NOT @form.valid', children: Text({ children: '{{@form.errors.email}}' }) })])).toEqual([])
    expect(problems([Input({ name: 'email', label: 'Email' }), Show({ when: '@form.filed', children: 'x' })]).join('\n')).toMatch(/no input of the form is named "filed"; did you mean filled\?/)
    expect(problems([Input({ name: 'email', label: 'Email' }), Text({ children: '{{@form.errors.mail}}' })]).join('\n')).toMatch(/no input of the form is named "mail"; did you mean email\?/)
  })

  it('names an action or a read the page does not hold', () => {
    const actions = { actions: (a: PageActions) => [a.flow('merge', { label: 'Merge', steps: [{ call: 'merge' }] })] }
    const tree = Page({ title: 'Promote', children: [Action({ name: 'merge' }), FunctionData({ name: 'devices', function: 'devices' }), Text({ children: '{{@read.devices.loading}} {{@read.device.loading}} {{@action.mege.ran}}' })] })
    expect(() => page('promote', tree, actions)).toThrow(/"@read.device": no <FunctionData name="device"> on the page reads it[\s\S]*"@action.mege": no <Action name="mege"> on the page runs it/)
    expect(() => page('promote', Page({ title: 'Promote', children: [Action({ name: 'merge' }), Text({ children: '{{@action.merge.running}}' })] }), actions)).not.toThrow()
  })

  it('refuses an input named as the form’s own state', () => {
    expect(problems([Input({ name: 'valid', label: 'Valid' })]).join('\n')).toMatch(/"valid" is the name of the form's own state/)
  })
})

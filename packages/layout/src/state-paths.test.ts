import { describe, expect, it } from 'vitest'
import { Show } from './blocks'
import { dialogFindings } from './check-dialog'
import { Dialog, dialog } from './dialog'
import { Text } from './elements'
import { FunctionData, Input } from './form-inputs'
import { isStatePath, statePathProblem, statePathsIn } from './state-paths'
import { models } from './testing/models'

const input = { models, actions: () => new Set<string>(), functions: new Set(['devices']) }

// What the dialog's own build and its checks at startup find
const problems = (children: Parameters<typeof Dialog>[0]['children']) => {
  try {
    return dialogFindings(dialog('test', Dialog({ title: 'Add', children })).toModel(), 'invoices', input).problems
  } catch (error) {
    return [(error as Error).message]
  }
}

describe('state paths', () => {
  it('tell the form’s own state and the app’s from an answer', () => {
    expect(isStatePath('@form.valid')).toBe(true)
    expect(isStatePath('@form.email')).toBe(false)
    expect(isStatePath('@action.merge.running')).toBe(true)
    expect(isStatePath('@read.devices.value.rows')).toBe(true)
    expect(isStatePath('@data.devices')).toBe(false)
  })

  it('are found in what a block fills, known before it draws', () => {
    expect(statePathsIn({ when: 'NOT @form.valid', title: '{{@action.merge.error}} for {{name}}' })).toEqual(['@form.valid', '@action.merge.error'])
  })

  it('say what they cannot read', () => {
    expect(statePathProblem('read', ['devices', 'rows'], '@read.devices.rows')).toMatch(/"rows" is not one of loading, refreshing, failed, error, value/)
    expect(statePathProblem('action', ['merge'], '@action.merge')).toMatch(/takes an action's name and one of running/)
    expect(statePathProblem('action', ['merge', 'ran'], '@action.merge.ran')).toBeUndefined()
    expect(statePathProblem('dialog', ['open'], '@dialog.open')).toBeUndefined()
    expect(statePathProblem('theme', ['light'], '@theme.light')).toMatch(/@theme.dark/)
  })

  it('read the form’s state in a dialog’s conditions and slots, and refuse a mistyped one', () => {
    expect(problems([Input({ name: 'email', label: 'Email' }), Show({ when: '@form.valid = false', children: Text({ children: '{{@form.errors.email}}' }) })])).toEqual([])
    expect(problems([Input({ name: 'email', label: 'Email' }), Show({ when: '@form.filed = true', children: 'x' })]).join('\n')).toMatch(/no input of the dialog is named "filed"; did you mean filled\?/)
    expect(problems([Input({ name: 'email', label: 'Email' }), Text({ children: '{{@form.errors.mail}}' })]).join('\n')).toMatch(/no input of the dialog is named "mail"; did you mean email\?/)
  })

  it('refuse an input named as the form’s own state', () => {
    expect(problems([Input({ name: 'valid', label: 'Valid' })]).join('\n')).toMatch(/"valid" is the name of the form's own state/)
  })

  it('name a read the dialog does not hold', () => {
    expect(problems([FunctionData({ name: 'devices', function: 'devices' }), Show({ when: '@read.devices.loading = true', children: 'Reading…' })])).toEqual([])
    expect(problems([FunctionData({ name: 'devices', function: 'devices' }), Text({ children: '{{@read.device.loading}}' })]).join('\n')).toMatch(/"@read.device": no <FunctionData name="device"> on the page reads it/)
  })
})

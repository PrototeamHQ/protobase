import { describe, expect, it } from 'vitest'
import { dialogFindings } from './check-dialog'
import { Dialog, dialog } from './dialog'
import { models } from './testing/models'
import { Input } from './form-inputs'
import { Action, Page, Show } from './blocks'
import { FunctionData } from './form-inputs'
import { page, type PageActions } from './page'
import { Text } from './elements'
import { isStatePath, stateNameProblems, statePathProblem, statePathsIn } from './state-paths'
import { Close, Open } from './open-blocks'
import { Form } from './page-form'

const input = { models, actions: () => new Set<string>(), functions: new Set<string>() }

// What the dialog's own build and its checks at startup find
const problems = (children: Parameters<typeof Dialog>[0]['children'], functions = input.functions) => {
  try {
    return dialogFindings(dialog('test', Dialog({ title: 'Add', children })).toModel(), 'invoices', { ...input, functions }).problems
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
    expect(statePathProblem('action', ['merge', 'ran'], '@action.merge.ran')).toBeUndefined()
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

  it('reads whether an Open is open, and refuses one the page does not have', () => {
    expect(isStatePath('@open.address')).toBe(true)
    expect(statePathProblem('open', ['address', 'shown'], '@open.address.shown')).toContain('@open takes an Open')
    const changing = (closes: string) =>
      Page({
        title: 'App',
        children: [
          Show({ when: 'NOT @open.address', children: Open({ name: 'address', label: 'Change address' }) }),
          Show({ when: '@open.address', children: Form({ submit: 'Save', call: 'set-address', closes, children: Input({ name: 'label', label: 'Address' }), beside: Close({ name: 'address', label: 'Cancel' }) }) }),
        ],
      })
    expect(() => page('app', changing('address'))).not.toThrow()
    expect(() => page('app', changing('adress'))).toThrow('"@open.adress": no <Open name="adress"> on the page opens it')
    expect(() => page('app', Page({ title: 'App', children: Show({ when: '@open.nothing', children: Text({ children: 'x' }) }) }))).toThrow('no <Open name="nothing">')
  })

  it('refuses an input named as the form’s own state', () => {
    expect(problems([Input({ name: 'valid', label: 'Valid' })]).join('\n')).toMatch(/"valid" is the name of the form's own state/)
  })

  it('read a name only from conditions and slots, not from the text a block shows', () => {
    expect(problems([Text({ children: 'Write to help@read.example.com' }), Show({ when: 'memo = "x@read.example"', children: 'x' })])).toEqual([])
    expect(problems([Show({ when: '@read.devices.loading = true', children: 'x' })]).join('\n')).toMatch(/no <FunctionData name="devices">/)
  })

  it('hold the reads a fallback draws and check the names it reads', () => {
    const read = { type: 'FunctionData', props: { name: 'devices' }, children: [] }
    const shown = { type: 'Text', props: {}, children: ['{{@read.devices.loading}}', '{{@read.hosts.loading}}'] }
    const tree = { type: 'Page', props: {}, children: [{ type: 'Graph', custom: true, props: {}, children: [], fallback: [read, shown] }] }
    expect(stateNameProblems(tree)).toEqual(['"@read.hosts": no <FunctionData name="hosts"> on the page reads it'])
  })

  it('read the members of a condition held in any prop, a nested one too', () => {
    const tree = { type: 'Page', props: {}, children: [{ type: 'Text', props: { lines: [{ text: 'Mail help@read.example.com', when: '@read.hosts.loading = true' }] }, children: [] }] }
    expect(stateNameProblems(tree)).toEqual(['"@read.hosts": no <FunctionData name="hosts"> on the page reads it'])
  })

  it("reads whether one input passes its own checks, and refuses one the form does not have", () => {
    expect(problems([Input({ name: 'host', label: 'Host' }), Show({ when: '@form.ok.host = true', children: Text({ children: 'x' }) })])).toEqual([])
    expect(problems([Input({ name: 'host', label: 'Host' }), Show({ when: '@form.ok.hots = true', children: Text({ children: 'x' }) })]).join('\n')).toMatch(/no input of the form is named "hots"/)
  })

  it('name a read the dialog does not hold', () => {
    const functions = new Set(['devices'])
    expect(problems([FunctionData({ name: 'devices', function: 'devices' }), Show({ when: '@read.devices.loading = true', children: 'Reading…' })], functions)).toEqual([])
    expect(problems([FunctionData({ name: 'devices', function: 'devices' }), Text({ children: '{{@read.device.loading}}' })], functions).join('\n')).toMatch(/"@read.device": no <FunctionData name="device"> on the page reads it/)
  })

  it('are found in what a block fills, known before it draws', () => {
    expect(statePathsIn({ when: 'NOT @form.valid', title: '{{@action.merge.error}} for {{name}}' })).toEqual(['@form.valid', '@action.merge.error'])
  })
})

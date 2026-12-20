import { describe, expect, it } from 'vitest'
import { CopyButton, Dialog, FunctionData, compileReadPlan, shell, type DialogModel } from '@protobase/layout'
import { signInActionProblems, signInActions } from './sign-in-actions'

const tree = Dialog({ title: 'Use the template', children: FunctionData({ name: 'steps', function: 'template-steps', children: CopyButton({ value: '{{command}}', label: 'Copy' }) }) })
const dialogs: DialogModel[] = [{ name: 'template', tree, reads: compileReadPlan(tree, { models: {} }).plan }]
const model = shell({
  actions: (a) => [a.flow('use_template', { label: 'Use this template', steps: [{ dialog: 'template' }] }), a.flow('keep', { label: 'Keep', steps: [{ call: 'keep-app' }] })],
  signIn: { notice: { text: 'A template', links: [{ label: 'Use this template', action: 'use_template' }] } },
}).toShellModel()

describe("the sign-in page's actions", () => {
  it('serves the actions its notices name, and their dialogs, when their functions are public', () => {
    const served = signInActions(model, dialogs, new Set(['template-steps']))
    expect([served.actions.map((action) => action.name), served.dialogs.map((dialog) => dialog.name)]).toEqual([['use_template'], ['template']])
    expect(signInActionProblems(model, dialogs, new Set(['template-steps']))).toEqual([])
  })

  it("refuses one that reads a function that is not public, or that the shell does not have", () => {
    expect(signInActionProblems(model, dialogs, new Set())).toEqual(['signIn notice link: action "use_template" calls or reads "template-steps", which is not public, so nobody signed out can run it: give it public: true'])
    const other = { ...model, signIn: { notices: [{ text: 'A template', links: [{ label: 'Go', action: 'missing' }] }] } }
    expect(signInActionProblems(other, dialogs, new Set(['template-steps']))).toEqual(['signIn notice link: action "missing" is no action of the shell'])
  })
})

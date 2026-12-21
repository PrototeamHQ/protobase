import { describe, expect, it } from 'vitest'
import { Action, Page, RecordCard } from './blocks'
import { view, type ActionModel } from '@protobase/schema'
import { actionReads } from './action-reads'
import { treeFindings } from './check-page'
import { Dialog, dialog } from './dialog'
import { FunctionData, Input } from './form-inputs'
import { pruneTree, type CallerAccess } from './prune-page'
import { models, restricted } from './testing/models'

type Props = Omit<Parameters<typeof Action>[0], 'name'>

// An Action on an invoice's record page, whose view has it
const actions = () => new Set(['lock'])
const onInvoice = (props: Props) => treeFindings(Action({ name: 'lock', ...props }), { models, actions, root: 'invoices' }).problems.join('\n')
const onSubscription = (props: Props) => treeFindings(Page({ title: 'Plan', children: RecordCard({ resource: 'subscriptions', recordKey: '1', children: Action({ name: 'lock', ...props }) }) }), { models, actions }).problems

describe("an Action's own dialog and success line", () => {
  it("read its dialog's form and its calls' answers, as the docs write them", () => {
    expect(onInvoice({ submit: [{ when: '@form.sending', text: 'Saving…' }, { text: 'Save {{number}}' }] })).toBe('')
    expect(onInvoice({ submitDisabled: 'NOT @form.valid' })).toBe('')
    expect(onInvoice({ submitDisabled: '@form.reason = null OR @user.roles:"guest"' })).toContain('ask whether it holds one with NOT @form.reason:*')
    expect(onInvoice({ ran: [{ when: '@data.merge.merged', text: 'Merged {{@data.merge.number}}' }, { text: 'Not merged' }] })).toBe('')
  })

  it('read the record as a Show does, through relations and counts', () => {
    for (const submitDisabled of ["plan.name = 'Pro'", 'invoices.count > 0', "status = 'canceled'"]) expect(onSubscription({ submitDisabled })).toEqual([])
  })

  it('take in their texts only what the browser fills them from, the values the records hold', () => {
    const texts: Array<[string, string]> = [["plan.name = 'Pro'", 'goes through the relation plan'], ['invoices.count > 0', '"invoices" is no field'], ['@user.roles:"admin"', '@user.roles'], ['@session.guest', '@session.guest']]
    for (const [when, says] of texts) {
      for (const prop of ['submit', 'ran']) expect(onSubscription({ [prop]: [{ when, text: 'A' }, { text: 'B' }] }).join('\n')).toMatch(new RegExp(`${prop} 1: .*${says.replace(/[.]/g, '\\.')}`))
    }
    for (const prop of ['submit', 'ran']) {
      expect(onSubscription({ [prop]: 'Paid {{plan.name}}' }).join('\n')).toContain('goes through the relation plan')
      expect(onSubscription({ [prop]: [{ when: "status = 'active'", text: 'Seats {{seatsUsed}}' }, { when: '@root.id > 0', text: 'x' }, { text: 'Plan {{plan}}' }] }).join('\n')).toBe(`<Page> › <RecordCard resource="subscriptions"> › <Action name="lock">: ${prop} 2: "@root.id": @root is the page's own record, and this page has none`)
    }
    expect(onInvoice({ submit: [{ when: "@root.status = 'open'", text: 'Pay {{@root.number}}' }], ran: 'Paid {{number}}' })).toBe('')
  })

  it("name only the inputs its action asks and the calls it makes, where the app's are known", () => {
    const ask = dialog('ask', Dialog({ title: 'Ask', children: [Input({ name: 'reason', label: 'Reason' }), FunctionData({ name: 'preview', function: 'preview', children: 'x' })] })).toModel()
    const lock = view('invoices').actions((a) => [a.flow('lock', { label: 'Lock', steps: [{ dialog: 'ask' }, { call: 'merge', name: 'merge' }, { call: 'tell' }] })]).toModel().actions
    const problems = (props: Props) => treeFindings(Action({ name: 'lock', ...props }), { models, actions, root: 'invoices', actionReads: () => actionReads(lock, [ask]) }).problems.join('\n')
    expect(problems({ submitDisabled: '@form.nope = 1' })).toBe('<Action name="lock">: submitDisabled: "@form.nope": action "lock" asks no input "nope"')
    for (const props of [{ submitDisabled: '@data.nope.x = 1' }, { submit: 'Save {{@data.nope.x}}' }, { ran: [{ when: '@data.tell.x = 1', text: 'x' }] }]) expect(problems(props)).toMatch(/action "lock" has no named call or read "(nope|tell)"/)
    expect(problems({ submitDisabled: "NOT @form.reason:* OR @data.preview.late = true OR @form.errors.reason:*", submit: [{ when: '@form.sending', text: 'Locking {{@form.reason}}' }, { text: 'Lock' }], ran: [{ when: '@data.merge.merged', text: '{{@data.merge.number}}' }] })).toBe('')
    // The action's own inputs, without a dialog
    const own = treeFindings(Action({ name: 'lock', submitDisabled: "@form.note = 'x'" }), { models, actions, root: 'invoices', actionReads: () => actionReads([{ name: 'lock', label: 'Lock', inputs: [{ name: 'note' }] } as unknown as ActionModel], []) })
    expect(own.problems).toEqual([])
  })

  it('are refused where they name what is not there, however it is written', () => {
    expect(onInvoice({ submitDisabled: 'nope > 0' })).toContain('submitDisabled: "nope" is no field of invoices')
    expect(onInvoice({ submitDisabled: '@root.nope > 0' })).toContain('submitDisabled: "@root.nope": "nope" is no field of invoices')
    expect(onInvoice({ submitDisabled: '@params.nope = 1' })).toContain('no SelectInput source="nope"')
    expect(onInvoice({ submit: [{ when: '@root.nope:*', text: 'Save {{nope}}' }] })).toMatch(/submit 1: "@root.nope"[\s\S]*submit 1: "nope" is no field/)
    expect(onInvoice({ ran: 'Paid {{nope}}' })).toContain('ran: "nope" is no field of invoices')
    expect(onInvoice({ submitDisabled: '@action.lock.nope' })).toContain('"nope" is not one of')
  })

  it('leave the button out for a caller who cannot read what they name', () => {
    const access: CallerAccess = { models: restricted({ invoices: ['total'] }), permissions: {}, actions }
    const served = (props: Props) => JSON.stringify(pruneTree(Page({ title: 'x', children: Action({ name: 'lock', ...props }) }), access, 'invoices')?.tree)
    for (const props of [{ submitDisabled: 'total > 0' }, { submitDisabled: '@root.total > 0' }, { ran: 'Paid {{total}}' }]) expect(served(props)).not.toContain('total')
    expect(served({ submitDisabled: "status = 'paid'" })).toContain('Action')
  })
})

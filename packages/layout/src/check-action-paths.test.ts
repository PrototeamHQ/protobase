import { describe, expect, it } from 'vitest'
import { Action, Page, RecordCard } from './blocks'
import { treeFindings } from './check-page'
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

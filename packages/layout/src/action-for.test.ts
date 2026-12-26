import { describe, expect, it } from 'vitest'
import type { ActionModel } from '@protobase/schema'
import { actionFor } from './action-for'

describe('actionFor', () => {
  const source: ActionModel = { name: 'source', label: 'View on {{host}}', bulk: false, run: { kind: 'link', href: '{{website}}' } }

  it("shows a link to a record's URL only while the record holds one, its label naming the host without www.", () => {
    expect(actionFor(source, { website: 'https://www.homes.example/rent/1' })).toEqual({ ...source, label: 'View on homes.example' })
    expect(actionFor(source, { website: 'https://wwwhomes.example/' })?.label).toBe('View on wwwhomes.example')
    expect(actionFor(source, { website: 'ftp://homes.example/' })).toBeUndefined()
    expect(actionFor(source, undefined)).toBeUndefined()
  })

  it('keeps a flow without hints and requires all targeted actions with hints', () => {
    const flow: ActionModel = { name: 'go', label: 'Go', bulk: false, run: { kind: 'flow', steps: [{ call: 'publish' }] }, requiresActions: ['build', 'deploy'] }
    expect(actionFor(flow, { id: 1 })).toBe(flow)
    expect(actionFor(flow, { id: 1 }, {}, [])).toBeUndefined()
    expect(actionFor(flow, { id: 1 }, {}, ['build'])).toBeUndefined()
    expect(actionFor(flow, { id: 1 }, {}, ['build', 'deploy'])).toBe(flow)
  })

  it('asks its question only on a record where confirmWhen holds', () => {
    const approve: ActionModel = { name: 'approve', label: 'Approve', bulk: false, confirm: 'Start it?', confirmWhen: 'starts', run: { kind: 'update', values: { verdict: 'approved' } } }
    const { confirmWhen: _, confirm: __, ...plain } = approve
    expect(actionFor(approve, { starts: true, verdict: null })).toEqual({ ...plain, confirm: 'Start it?' })
    expect(actionFor(approve, { starts: false, verdict: null })).toEqual(plain)
  })

  it('shows a link to a resource the record names only once the app has that resource', () => {
    const open: ActionModel = { name: 'open', label: 'Open table', bulk: false, run: { kind: 'link', to: { kind: 'list', resource: '{{name}}' } } }
    expect(actionFor(open, { name: 'notes' }, { notes: {} })).toBe(open)
    expect(actionFor(open, { name: 'notes' }, { tasks: {} })).toBeUndefined()
    expect(actionFor(open, { name: null }, { notes: {} })).toBeUndefined()
    expect(actionFor(open, { name: 'toString' })).toBeUndefined()
  })

  it('leaves out an update on a record that holds its values already', () => {
    const markPaid: ActionModel = { name: 'markPaid', label: 'Mark as paid', bulk: false, run: { kind: 'update', values: { paid: true } } }
    expect(actionFor(markPaid, { paid: true })).toBeUndefined()
    expect(actionFor(markPaid, { paid: false })).toBe(markPaid)
    expect(actionFor(markPaid, {})).toBe(markPaid)
  })

  it('shows an update that asks for input even when the record holds its values already', () => {
    const answer: ActionModel = { name: 'answer', label: 'Answer', bulk: false, inputs: [{ name: 'a', kind: 'text', label: 'A', required: true }], run: { kind: 'update', values: { paid: true } } }
    expect(actionFor(answer, { paid: true })).toBe(answer)
  })

  it("leaves out an action on a record its condition does not hold for, unless it disables there instead", () => {
    const reboot: ActionModel = { name: 'reboot', label: 'Reboot', bulk: false, when: "status = 'running'", run: { kind: 'delete' } }
    expect(actionFor(reboot, { status: 'running' })).toBe(reboot)
    expect(actionFor(reboot, { status: 'stopped' })).toBeUndefined()
    const disabled: ActionModel = { ...reboot, otherwise: 'disable', reason: 'The VM is not running' }
    expect(actionFor(disabled, { status: 'stopped' })).toBe(disabled)
  })

  it('shows an update its condition disables even where the record holds its values', () => {
    const forceOff: ActionModel = { name: 'force_off', label: 'Force off', bulk: false, when: "status = 'running'", otherwise: 'disable', reason: 'The VM is not running', run: { kind: 'update', values: { status: 'stopped' } } }
    expect(actionFor(forceOff, { status: 'stopped' })).toBe(forceOff)
  })

  it('leaves every other action as it is', () => {
    const update: ActionModel = { name: 'ship', label: 'Ship to {{host}}', bulk: false, run: { kind: 'update', values: { status: 'shipped' } } }
    const mail: ActionModel = { name: 'mail', label: 'Mail', bulk: false, run: { kind: 'link', href: 'mailto:{{email}}' } }
    expect(actionFor(update, undefined)).toBe(update)
    expect(actionFor(mail, {})).toBe(mail)
  })
})

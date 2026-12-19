import { describe, expect, it } from 'vitest'
import { actions as a } from './view-actions'

describe('action conditions and variants', () => {
  it('keeps the condition, the disabled reason and the danger variant', () => {
    expect(a.update('reboot', { label: 'Reboot', icon: 'restart', when: "status = 'running'", set: { status: 'rebooting' }, bulk: true })).toEqual({
      name: 'reboot',
      label: 'Reboot',
      icon: 'restart',
      bulk: true,
      when: "status = 'running'",
      run: { kind: 'update', values: { status: 'rebooting' } },
    })
    expect(a.create('force_off', { resource: 'notes', values: {}, label: 'Force off', when: "status = 'running'", otherwise: 'disable', reason: 'The VM is not running', variant: 'danger' })).toEqual({
      name: 'force_off',
      label: 'Force off',
      bulk: false,
      when: "status = 'running'",
      otherwise: 'disable',
      reason: 'The VM is not running',
      variant: 'danger',
      run: { kind: 'create', resource: 'notes', values: {} },
    })
  })

  it('marks an action that sends from the person\'s own mailbox, and leaves the mark out otherwise', () => {
    expect(a.flow('send_invoice', { label: 'Send', mailbox: true, steps: [{ call: 'send-invoice' }] })).toEqual({ name: 'send_invoice', label: 'Send', bulk: false, run: { kind: 'flow', steps: [{ call: 'send-invoice' }] }, mailbox: true })
    expect(a.flow('archive', { label: 'Archive', mailbox: false, steps: [{ call: 'archive' }] })).toEqual({ name: 'archive', label: 'Archive', bulk: false, run: { kind: 'flow', steps: [{ call: 'archive' }] } })
  })

  it('keeps where its question is asked, which needs the question', () => {
    expect(a.update('approve', { label: 'Approve', confirm: 'Start it?', confirmWhen: 'starts', set: { verdict: 'approved' } })).toMatchObject({ confirm: 'Start it?', confirmWhen: 'starts' })
    expect(() => a.update('approve', { label: 'Approve', confirmWhen: 'starts', set: { verdict: 'approved' } })).toThrow('Action "approve": "confirmWhen" needs the "confirm" it asks')
  })

  it('leaves out an explicit hide, the default', () => {
    expect(a.remove('drop', { label: 'Drop', when: "status = 'stopped'", otherwise: 'hide' })).toEqual({ name: 'drop', label: 'Drop', bulk: false, when: "status = 'stopped'", run: { kind: 'delete' } })
  })

  it('refuses a fallback without a condition, a disabled button without a reason and a reason it never shows', () => {
    expect(() => a.create('x', { resource: 'notes', values: {}, label: 'X', otherwise: 'disable', reason: 'No' })).toThrow('Action "x": "otherwise" and "reason" need a "when" condition')
    expect(() => a.create('x', { resource: 'notes', values: {}, label: 'X', when: ' ' })).toThrow('Action "x": "when" is empty')
    expect(() => a.create('x', { resource: 'notes', values: {}, label: 'X', when: 'done', otherwise: 'disable' })).toThrow('Action "x": a button disabled by "when" needs a "reason"')
    expect(() => a.create('x', { resource: 'notes', values: {}, label: 'X', when: 'done', reason: 'Not done' })).toThrow(`Action "x": "reason" shows only with otherwise: 'disable'`)
  })
})

describe('create actions', () => {
  it('keeps the resource, the values and the inputs', () => {
    const start = a.create('start', {
      label: 'Start',
      resource: 'operations',
      values: { kind: 'vm.start', vm_id: '{{id}}', note: '{{@form.note}}' },
      inputs: (i) => [i.text('note', { label: 'Note' })],
      bulk: true,
    })
    expect(start).toEqual({
      name: 'start',
      label: 'Start',
      bulk: true,
      inputs: [{ name: 'note', kind: 'text', label: 'Note', required: true }],
      run: { kind: 'create', resource: 'operations', values: { kind: 'vm.start', vm_id: '{{id}}', note: '{{@form.note}}' } },
    })
  })

  it('refuses a create with no resource or a value from an input it does not ask for', () => {
    expect(() => a.create('x', { label: 'X', resource: '', values: {} })).toThrow('Action "x": it names no resource')
    expect(() => a.create('x', { label: 'X', resource: 'operations', values: { note: '{{@form.note}}' } })).toThrow('Action "x": "{{@form.note}}" names input "note", which it does not ask for')
  })

  it('goes to the record it made with open, which does not run in bulk', () => {
    expect(a.create('refresh', { label: 'Refresh', resource: 'operations', values: { kind: 'host.refresh' }, open: true }).run).toEqual({ kind: 'create', resource: 'operations', values: { kind: 'host.refresh' }, open: true })
    expect(a.create('refresh', { label: 'Refresh', resource: 'operations', values: {}, open: false }).run).toEqual({ kind: 'create', resource: 'operations', values: {} })
    expect(() => a.create('x', { label: 'X', resource: 'operations', values: {}, open: true, bulk: true })).toThrow('Action "x": "open" goes to the one record it made, so it does not run in bulk')
  })
})

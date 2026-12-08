import { describe, expect, it } from 'vitest'
import { flowBody, flowStepErrors } from './flow-steps'
import { actions as a } from './view-actions'

describe('flow actions', () => {
  const steps = [{ dialog: 'send_invoice' }, { call: 'send-invoice', body: { id: '{{id}}', from: '{{@form.from}}', number: '{{@data.preview.number}}' } }]

  it('keeps its steps, mailbox and condition', () => {
    expect(a.flow('send_invoice', { label: 'Send', icon: 'send', mailbox: true, when: "status = 'draft'", steps })).toEqual({
      name: 'send_invoice',
      label: 'Send',
      icon: 'send',
      bulk: false,
      when: "status = 'draft'",
      run: { kind: 'flow', steps },
      mailbox: true,
    })
  })

  it('refuses no steps, a step of another shape, a slot that is no path and a dialog read before any dialog', () => {
    expect(flowStepErrors([])).toEqual(['a flow takes at least one step'])
    expect(flowStepErrors([{ dialog: '' }])).toEqual(["step 1: a dialog step is { dialog: '<name>' }"])
    expect(flowStepErrors([{ call: 'f', go: 1 } as never])).toEqual(["step 1: a step is { dialog: '<name>' } or { call: '<function>', body? }"])
    expect(flowStepErrors([{ call: 'f', body: { a: '{{a b}}' } }])).toEqual(['step 1: "{{a b}}" holds no path; write a field\'s name, @form.<input> or @data.<name>.<key>'])
    expect(flowStepErrors([{ call: 'f', body: { from: '{{@form.from}}' } }])).toEqual(['step 1: "{{@form.from}}" reads a dialog, and no dialog step comes before this call'])
    expect(() => a.flow('x', { label: 'X', steps: [] })).toThrow('Action "x": a flow takes at least one step')
  })

  it('fills a body: a whole slot keeps its type, a slot without a value leaves its key out, text is filled as text', () => {
    const values: Record<string, unknown> = { id: 7, '@form.from': '', '@data.preview.number': '2026-001', '@form.to': undefined, '@form.note': null }
    const body = { id: '{{id}}', kind: 'send', from: '{{@form.from}}', to: '{{@form.to}}', note: '{{@form.note}}', number: '{{@data.preview.number}}', subject: 'Invoice {{@data.preview.number}}' }
    expect(flowBody(body, (path) => values[path])).toEqual({ id: 7, kind: 'send', from: '', number: '2026-001', subject: 'Invoice 2026-001' })
  })

  it('posts a null the body writes, which clears a value, and leaves out only a slot without one', () => {
    expect(flowBody({ id: '{{id}}', note: null, reason: '{{@form.reason}}', nested: { at: null } }, (path) => (path === 'id' ? 7 : undefined))).toEqual({ id: 7, note: null, nested: { at: null } })
  })

  it('leaves out an item of a list whose slot has no value, and keeps a null the list writes', () => {
    expect(flowBody({ ids: ['{{id}}', '{{@form.other}}', null] }, (path) => (path === 'id' ? 7 : undefined))).toEqual({ ids: [7, null] })
  })
})

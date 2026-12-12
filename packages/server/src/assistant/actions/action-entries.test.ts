import type { ActionModel, ResourceModel, ViewModel } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { actionEntry, recordActions, resourceActions } from './action-entries'
import type { ActionCatalog } from './tool-actions'

const invoices = { name: 'invoices', primaryKey: ['id'], fields: { id: { name: 'id', readOnly: true }, status: { name: 'status', readOnly: false }, summary: { name: 'summary', readOnly: true } } } as unknown as ResourceModel
const pay: ActionModel = { name: 'pay', label: 'Mark paid', bulk: false, when: "status = 'open'", otherwise: 'disable', reason: 'Only an open invoice', run: { kind: 'update', values: { status: 'paid' } } }
const remove: ActionModel = { name: 'remove', label: 'Delete', bulk: false, variant: 'danger', confirm: 'Delete it?', run: { kind: 'delete' } }
const summarize: ActionModel = { name: 'summarize', label: 'Summarize', bulk: false, run: { kind: 'ai', writes: 'summary' } }
const send: ActionModel = { name: 'send', label: 'Send', bulk: false, when: "status = 'draft'", run: { kind: 'flow', steps: [{ call: 'send-invoice' }] } }
const print: ActionModel = { name: 'print', label: 'Print', bulk: false }
const view = { resource: 'invoices', fields: {}, layout: [], actions: [pay, remove, summarize, send, print] } as unknown as ViewModel

const catalog = (permissions: { update: boolean; delete: boolean }): ActionCatalog => ({ models: [invoices], views: [view], permissions: { invoices: permissions }, dialogs: [] })

describe('resourceActions', () => {
  it('keeps the actions the caller may run, as their buttons are enabled', () => {
    expect(resourceActions(catalog({ update: true, delete: true }), 'invoices')?.actions.map((action) => action.name)).toEqual(['pay', 'remove', 'send', 'print'])
    expect(resourceActions(catalog({ update: false, delete: false }), 'invoices')?.actions.map((action) => action.name)).toEqual(['send', 'print'])
  })

  it('has nothing for a resource the caller may not read', () => {
    expect(resourceActions(catalog({ update: true, delete: true }), 'orders')).toBeUndefined()
  })
})

describe('actionEntry', () => {
  it('names what an action does, its question, whether it is a danger and its condition', () => {
    expect([remove, send, print].map(actionEntry)).toEqual([
      { name: 'remove', label: 'Delete', kind: 'delete', confirm: 'Delete it?', danger: true },
      { name: 'send', label: 'Send', kind: 'flow', when: "status = 'draft'" },
      { name: 'print', label: 'Print', kind: 'browser' },
    ])
  })
})

describe('recordActions', () => {
  it("lists the record's buttons: one whose condition fails is left out, or disabled with its reason", () => {
    expect(recordActions([pay, send, print], { id: 7, status: 'draft' }, new Set(['invoices']))).toEqual([
      { name: 'pay', label: 'Mark paid', kind: 'update', disabled: 'Only an open invoice' },
      { name: 'send', label: 'Send', kind: 'flow' },
      { name: 'print', label: 'Print', kind: 'browser' },
    ])
  })

  it('leaves out an update that would change nothing', () => {
    expect(recordActions([{ ...pay, when: undefined }], { id: 7, status: 'paid' }, new Set())).toEqual([])
  })
})

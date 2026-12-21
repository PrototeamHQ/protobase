/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import { Action, Dialog, FunctionData, Input, ModalForm, Text, dialog, pruneDialog } from '@protobase/layout'
import type { ActionModel, FieldModel, ResourceModel, ViewModel } from '@protobase/schema'
import { openedDialogs, servedDialogs, withServedFlows } from './meta-flows'

const field = (name: string, type: FieldModel['type']): FieldModel => ({ name, column: name, type, nullable: false, readOnly: false, filterable: true, sortable: true, aliases: [] })
const invoices: ResourceModel = { name: 'invoices', table: { name: 'invoices' }, primaryKey: ['id'], fields: { id: field('id', 'integer'), number: field('number', 'text') } }

// Send asks for an address inside the preview, and posts the preview's number with it
const send = dialog(
  'send_invoice',
  <Dialog title="Send invoice">
    <FunctionData name="preview" function="send-preview" query={{ id: '{{id}}' }}>
      <Text>{'{{subject}}'}</Text>
      <Input name="to" type="email" label="To" />
    </FunctionData>
  </Dialog>,
).toModel()

const flow: ActionModel = {
  name: 'send',
  label: 'Send',
  bulk: false,
  run: { kind: 'flow', steps: [{ dialog: 'send_invoice' }, { call: 'send-invoice', body: { id: '{{id}}', to: '{{@form.to}}', number: '{{@data.preview.number}}' } }] },
}
const view = { resource: 'invoices', fields: {}, layout: [], actions: [flow], filters: [] } as unknown as ViewModel

const served = (functions: (name: string) => boolean) => {
  const dialogs = [pruneDialog(send, 'invoices', { models: { invoices }, permissions: {}, actions: () => new Set(), functions })].flatMap((found) => found ?? [])
  return withServedFlows(view, invoices, dialogs, functions).actions.map((action) => action.name)
}

describe('served flows', () => {
  it('keeps a flow whose dialog and calls the caller gets', () => {
    expect(served(() => true)).toEqual(['send'])
  })

  it('leaves out a flow whose call reads an input or read the caller was served the dialog without', () => {
    expect(served((name) => name === 'send-invoice')).toEqual([])
  })

  it('leaves out a flow whose call the caller may not make', () => {
    expect(served((name) => name === 'send-preview')).toEqual([])
  })

  it("keeps a flow without the buttons of its dialog whose calls the caller may not make", () => {
    const steps = [{ dialog: 'send_invoice', buttons: [{ label: 'Send a test', calls: [{ call: 'send-test', body: { to: '{{@form.to}}' } }] }] }, ...(flow.run?.kind === 'flow' ? flow.run.steps.slice(1) : [])]
    const tested = { ...view, actions: [{ ...flow, run: { kind: 'flow' as const, steps } }] }
    const dialogs = [pruneDialog(send, 'invoices', { models: { invoices }, permissions: {}, actions: () => new Set(), functions: () => true })!]
    const run = (functions: (name: string) => boolean) => withServedFlows(tested, invoices, dialogs, functions).actions[0]?.run
    expect(run(() => true)).toEqual({ kind: 'flow', steps })
    expect(run((name) => name !== 'send-test')).toEqual({ kind: 'flow', steps: [{ dialog: 'send_invoice' }, ...steps.slice(1)] })
  })
})

describe('opened dialogs', () => {
  const served = { ...send, resource: 'invoices' }

  it('keeps a dialog a flow the caller gets opens on its resource', () => {
    expect(openedDialogs([served], [view])).toEqual([served])
  })

  it('leaves out a dialog whose flows were all left out', () => {
    expect(openedDialogs([served], [{ ...view, actions: [] }])).toEqual([])
  })
})

describe('served dialogs', () => {
  // A dialog that edits the record's number and offers Approve and Send, which is a flow
  const review = dialog(
    'review',
    <Dialog title="Review">
      <ModalForm mode="edit" label="Edit" fields={['number']} />
      <Action name="approve" />
      <Action name="send" />
    </Dialog>,
  ).toModel()
  const approve: ActionModel = { name: 'approve', label: 'Approve', bulk: false, run: { kind: 'delete' } }
  const withApprove = { ...view, actions: [approve, flow] } as ViewModel
  const blocks = (update: boolean) => {
    const [served] = servedDialogs([{ dialog: review, resources: ['invoices'] }], [withApprove], { models: { invoices }, permissions: { invoices: { create: false, update } }, functions: () => true })
    return served?.tree.children.map((child) => (typeof child === 'string' ? child : `${child.type}${child.props.name ? ` ${String(child.props.name)}` : ''}`))
  }

  it("keeps the forms the caller may submit and the caller's actions but flows", () => {
    expect(blocks(true)).toEqual(['ModalForm', 'Action approve'])
  })

  it('leaves out a form the caller may not submit', () => {
    expect(blocks(false)).toEqual(['Action approve'])
  })

  it('serves a dialog only on a resource the caller has a view of', () => {
    expect(servedDialogs([{ dialog: review, resources: ['invoices'] }], [], { models: { invoices }, permissions: {}, functions: () => true })).toEqual([])
  })
})

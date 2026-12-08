/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import { Dialog, FunctionData, Input, Text, dialog, pruneDialog } from '@protobase/layout'
import type { ActionModel, FieldModel, ResourceModel, ViewModel } from '@protobase/schema'
import { withServedFlows } from './meta-flows'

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
})

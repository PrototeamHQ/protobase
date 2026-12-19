/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import { Dialog, dialog } from './dialog'
import { FunctionData, Input } from './form-inputs'
import type { FieldModel, FlowStep, ResourceModel } from '@protobase/schema'
import { flowStepProblems } from './flow-steps'

const field = (name: string, type: FieldModel['type']): FieldModel => ({ name, column: name, type, nullable: false, readOnly: false, filterable: true, sortable: true, aliases: [] })
const invoices: ResourceModel = { name: 'invoices', table: { name: 'invoices' }, primaryKey: ['id'], fields: { id: field('id', 'integer') } }

const send = dialog(
  'send_invoice',
  <Dialog title="Send invoice">
    <FunctionData name="preview" function="send-preview" query={{ id: '{{id}}' }}>
      <Input name="to" type="email" label="To" />
    </FunctionData>
  </Dialog>,
).toModel()

const problems = (body: Record<string, unknown>) => {
  const steps: FlowStep[] = [{ dialog: 'send_invoice' }, { call: 'send-invoice', body }]
  return flowStepProblems(steps, invoices, [{ ...send, resource: 'invoices' }], () => true)
}

const key = dialog(
  'set_key',
  <Dialog title="Set the key">
    <Input name="label" label="Name" />
    <Input name="value" type="secret" label="Value" />
  </Dialog>,
).toModel()

describe('flowStepProblems', () => {
  it("gives a secret input's value to its own dialog's calls only, never a later step or a go step", () => {
    const dialogs = [{ ...send, resource: 'invoices' }, { ...key, resource: 'invoices' }]
    const steps = (after: FlowStep[]): FlowStep[] => [{ dialog: 'set_key' }, { call: 'set-key', body: { value: '{{@form.value}}', label: '{{@form.label}}' } }, ...after]
    expect(flowStepProblems(steps([{ go: '/done?label={{@form.label}}' }]), invoices, dialogs, () => true)).toEqual([])
    expect(flowStepProblems(steps([{ go: '/done?v={{@form.value}}' }]), invoices, dialogs, () => true)).toEqual(['step 3: "{{@form.value}}" reads the secret input "value", whose value only the calls of its own dialog\'s button get'])
    expect(flowStepProblems(steps([{ dialog: 'send_invoice' }, { call: 'log', body: { v: '{{@form.value}}' } }]), invoices, dialogs, () => true)).toEqual(['step 4: "{{@form.value}}" reads the secret input "value", whose value only the calls of its own dialog\'s button get'])
  })


  it('takes an input, a read and its keys, and a field of the record', () => {
    expect(problems({ id: '{{id}}', to: '{{@form.to}}', number: '{{@data.preview.number}}' })).toEqual([])
  })

  it('refuses a path that reads into an input, whose value is no record', () => {
    expect(problems({ to: '{{@form.to.domain}}' })).toEqual(['step 2: "{{@form.to.domain}}" reads into the input "to", whose value is no record'])
  })

  const checked = (steps: FlowStep[]) => flowStepProblems(steps, invoices, [{ ...send, resource: 'invoices' }], () => true)

  it("lets the steps after a named call read its answer, a go step's URL and address included", () => {
    expect(checked([{ call: 'sign-in-link', name: 'signin', body: { id: '{{id}}' } }, { call: 'audit', body: { url: '{{@data.signin.url}}' } }, { go: '{{@data.signin.url}}', newTab: true }])).toEqual([])
    expect(checked([{ dialog: 'send_invoice' }, { call: 'send-invoice', name: 'sent' }, { go: { kind: 'record', resource: 'invoices', key: '{{@data.sent.id}}' } }])).toEqual([])
  })

  it("refuses a go step that reads an answer no call before it is named for, or a field the record does not have", () => {
    expect(checked([{ call: 'sign-in-link', body: {} }, { go: '{{@data.signin.url}}' }])).toEqual(['step 2: "{{@data.signin.url}}" names no <FunctionData> of the dialogs before it nor a named call before it'])
    expect(checked([{ go: { kind: 'record', resource: 'invoices', key: '{{customer_id}}' } }])).toEqual(['step 1: "{{customer_id}}": "customer_id" is no field of invoices'])
  })

  it("refuses a call named as one of the flow's function reads, which @data reads by the same name", () => {
    expect(checked([{ call: 'send-preview', name: 'preview' }, { dialog: 'send_invoice' }])).toEqual(['step 1: the call is named "preview", as a <FunctionData> of the flow\'s dialogs is; name it otherwise'])
  })
})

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

describe('flowStepProblems', () => {
  it('takes an input, a read and its keys, and a field of the record', () => {
    expect(problems({ id: '{{id}}', to: '{{@form.to}}', number: '{{@data.preview.number}}' })).toEqual([])
  })

  it('refuses a path that reads into an input, whose value is no record', () => {
    expect(problems({ to: '{{@form.to.domain}}' })).toEqual(['step 2: "{{@form.to.domain}}" reads into the input "to", whose value is no record'])
  })
})

import { describe, expect, it } from 'vitest'
import { describeResourceTool, getRecordTool } from '../record-tools'
import { actionContext } from './testing/catalog'

describe('the actions the record tools list', () => {
  it('describe_resource lists the actions the caller may run on the resource', async () => {
    const described = JSON.parse(await describeResourceTool().run({ resource: 'invoices' }, actionContext().context))
    expect(described.actions).toEqual([
      { name: 'pay', label: 'Mark paid', kind: 'update', when: "status = 'open'" },
      { name: 'remove', label: 'Delete', kind: 'delete', confirm: 'Delete this invoice?', danger: true },
      { name: 'summarize', label: 'Summarize', kind: 'ai' },
      { name: 'send', label: 'Send', kind: 'flow', when: "status = 'draft'" },
      { name: 'open_site', label: 'Open', kind: 'link' },
      { name: 'print', label: 'Print', kind: 'browser' },
    ])
  })

  it('get_record lists what the record offers, reading it whole for the conditions when it returns some fields', async () => {
    const { context, records } = actionContext()
    const read = JSON.parse(await getRecordTool().run({ resource: 'invoices', key: 7, fields: ['number'] }, context))
    expect(read.actions.map((action: { name: string }) => action.name)).toEqual(['remove', 'summarize', 'send', 'open_site', 'print'])
    expect(records.get).toHaveBeenLastCalledWith('invoices', 7, { show_deleted: false })
  })

  it('lists none without the actions of the MCP endpoint, as in the dock', async () => {
    const { context } = actionContext()
    const { actions: _actions, ...dock } = context
    expect(JSON.parse(await describeResourceTool().run({ resource: 'invoices' }, dock))).not.toHaveProperty('actions')
    expect(JSON.parse(await getRecordTool().run({ resource: 'invoices', key: 7 }, dock))).not.toHaveProperty('actions')
  })
})

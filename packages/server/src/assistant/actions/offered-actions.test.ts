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
      { name: 'view_site', label: 'View on {{host}}', kind: 'link' },
      { name: 'transfer', label: 'Transfer', kind: 'flow' },
      { name: 'refresh', label: 'Refresh', kind: 'flow' },
      { name: 'portal', label: 'Open portal', kind: 'flow' },
      { name: 'print', label: 'Print', kind: 'browser' },
      { name: 'credit', label: 'Credit', kind: 'create' },
    ])
  })

  it('get_record lists what the record offers from the one read of the whole record it returns some fields of', async () => {
    const { context, records } = actionContext()
    const read = JSON.parse(await getRecordTool().run({ resource: 'invoices', key: 7, fields: ['number'] }, context))
    expect(read).toMatchObject({ record: { number: 'F-7' }, etag: '"v1"' })
    expect(Object.keys(read.record)).toEqual(['number'])
    expect(read.actions.map((action: { name: string }) => action.name)).toEqual(['remove', 'summarize', 'send', 'open_site', 'transfer', 'refresh', 'portal', 'print', 'credit'])
    expect(records.get).toHaveBeenCalledExactlyOnceWith('invoices', 7, { show_deleted: false })
  })

  it('lists none without the actions of the MCP endpoint, as in the dock', async () => {
    const { context } = actionContext()
    const { actions: _actions, ...dock } = context
    expect(JSON.parse(await describeResourceTool().run({ resource: 'invoices' }, dock))).not.toHaveProperty('actions')
    expect(JSON.parse(await getRecordTool().run({ resource: 'invoices', key: 7 }, dock))).not.toHaveProperty('actions')
  })
})

import { describe, expect, it } from 'vitest'
import { Action, Dialog, FieldItems, FunctionData, Input, Page, RecordRepeater, Text, dialog, page } from '@protobase/layout'
import { checkPageActions } from './page-actions'
import { noRecordDialogFindings } from './action-checks'

const rename = dialog('rename_device', Dialog({ title: 'Rename {{name}}', children: Input({ name: 'name', label: 'Name', defaultValue: '{{name}}' }) })).toModel()
const devices = page(
  'network',
  Page({ title: 'Network', children: FunctionData({ name: 'network', function: 'network-devices', children: FieldItems({ source: 'devices', children: RecordRepeater({ children: [Text({ children: '{{name}}' }), Action({ name: 'rename' })] }) }) }) }),
  { actions: (a) => [a.flow('rename', { label: 'Rename', steps: [{ dialog: 'rename_device' }, { call: 'rename-device', body: { id: '{{id}}', name: '{{@form.name}}' } }] })] },
).toModel()
const input = { models: {}, actions: () => new Set<string>(), pages: new Set(['network']), functions: new Set(['network-devices', 'rename-device']), dialogs: [rename] }

describe("a page action's dialog", () => {
  it('reads the row its action sits in, its title and its inputs alike', () => {
    expect(() => checkPageActions([devices], input)).not.toThrow()
  })

  it("is no row's for an action of the shell, which sits in none", () => {
    expect(noRecordDialogFindings(devices.actions!, input, 'a shell action').problems[0]).toMatch(/dialog "rename_device" of a shell action: .*name/)
  })
})

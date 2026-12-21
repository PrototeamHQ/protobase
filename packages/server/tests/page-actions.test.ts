import { Kysely } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { Action, CopyButton, Dialog, FieldItems, FunctionData, Input, Page, RecordRepeater, Text, TextField, dialog, page } from '@protobase/layout'
import { defineRoles, f, resource, view } from '@protobase/schema'
import { createAdmin } from '../src/create-admin'
import { defineFunction } from '../src/functions/define-function'
import { signTestToken, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb, type SnapshotDb } from '../../../test-support/sql-snapshot'

// A workspace's network page in a hosting console: its devices come from one call to the platform's function, each row
// with its own Rename and Revoke, and Approve on those waiting; a new auth key is shown once, in the dialog after the
// call that made it. None of them is a record of the app, so the page declares its own actions.

const notes = resource('notes')
  .table('notes')
  .fields({ id: f.integer().readOnly(), title: f.text() })
  .primaryKey((r) => r.id)

const roles = defineRoles({ member: ['notes.read'], owner: ['notes.read'] })

const ok = defineFunction({ roles: ['owner'] }, async () => Response.json({ ok: true }))
const functions = {
  'network-devices': defineFunction({ roles: ['member', 'owner'] }, async () => Response.json({ devices: [{ id: 'd1', name: 'laptop', status: 'pending' }] })),
  'rename-device': ok,
  'revoke-device': ok,
  'approve-device': ok,
  'create-key': defineFunction({ roles: ['owner'] }, async () => Response.json({ key: 'tskey-once' })),
}

const rename = dialog('rename_device', Dialog({ title: 'Rename the device', children: Input({ name: 'name', label: 'Name', required: true }) }))
const created = dialog('key_created', Dialog({ title: 'Your new key', description: 'Copy it now: it is not shown again.', children: CopyButton({ value: '{{@data.created.key}}', label: 'Copy the key' }) }))

const row = [TextField({ source: 'name' }), Action({ name: 'rename' }), Action({ name: 'revoke' }), Action({ name: 'approve' })]
const network = page(
  'network',
  Page({
    title: 'Network',
    children: [FunctionData({ name: 'network', function: 'network-devices', children: FieldItems({ source: 'devices', children: RecordRepeater({ children: row }) }) }), Action({ name: 'new_key' }), Text({ children: 'Devices' })],
  }),
  {
    actions: (a) => [
      a.flow('rename', { label: 'Rename', steps: [{ dialog: 'rename_device' }, { call: 'rename-device', body: { id: '{{id}}', name: '{{@form.name}}' } }] }),
      a.flow('revoke', { label: 'Revoke', steps: [{ call: 'revoke-device', body: { id: '{{id}}' } }] }),
      a.flow('approve', { label: 'Approve', when: "status = 'pending'", steps: [{ call: 'approve-device', body: { id: '{{id}}' } }] }),
      a.flow('new_key', { label: 'New auth key', steps: [{ call: 'create-key', name: 'created' }, { dialog: 'key_created' }] }),
    ],
  },
)

let pg: SnapshotDb
beforeAll(async () => {
  pg = await openSnapshotDb('empty')
})
const db = () => new Kysely<any>({ dialect: pg.dialect })

const start = (pages = [network], dialogs = [rename, created]) => () =>
  createAdmin({ resources: [notes], views: [view<typeof notes>('notes')], pages, dialogs, functions, db: db(), authenticate: testAuthenticator, options: { roles } })

const metaAs = async (role: string) => (await (await start()().request('/api/meta', { headers: { authorization: `Bearer ${signTestToken({ roles: [role] })}` } })).json()) as { pages: Array<{ name: string; tree: unknown; actions?: Array<{ name: string; when?: string }> }>; dialogs?: Array<{ name: string; resource?: string }> }

describe("a page's own actions", () => {
  it('serve the actions the caller may run, with a condition on the item for the page to decide, and the dialogs they open on no record', async () => {
    const body = await metaAs('owner')
    const shown = body.pages.find((entry) => entry.name === 'network')!
    expect(shown.actions?.map((action) => action.name)).toEqual(['rename', 'revoke', 'approve', 'new_key'])
    expect(shown.actions?.find((action) => action.name === 'approve')?.when).toBe("status = 'pending'")
    expect(body.dialogs?.map((entry) => [entry.name, entry.resource])).toEqual([['rename_device', undefined], ['key_created', undefined]])
    expect(JSON.stringify(shown.tree)).toContain('"name":"rename"')
  })

  it('leave out, with the Actions that place them, those whose calls the caller may not make', async () => {
    const body = await metaAs('member')
    const shown = body.pages.find((entry) => entry.name === 'network')!
    expect(shown).not.toHaveProperty('actions')
    expect(JSON.stringify(shown.tree)).not.toContain('"type":"Action"')
    expect(body).not.toHaveProperty('dialogs')
  })

  it('stop startup on one that reads the item placed in none, on a dialog that reads an answer no call before it gives, and on a missing function', () => {
    const outside = page('outside', Page({ title: 'x', children: Action({ name: 'revoke' }) }), { actions: (a) => [a.flow('revoke', { label: 'Revoke', steps: [{ call: 'revoke-device', body: { id: '{{id}}' } }] })] })
    expect(start([outside])).toThrow('"revoke" reads the item it is placed in, but sits in none')
    const early = page('early', Page({ title: 'x', children: Action({ name: 'new_key' }) }), { actions: (a) => [a.flow('new_key', { label: 'New', steps: [{ dialog: 'key_created' }, { call: 'create-key', name: 'created' }] })] })
    expect(start([early])).toThrow(/dialog "key_created" of Page "early"'s actions: .*@data\.created/)
    const missing = page('missing', Page({ title: 'x', children: Action({ name: 'go' }) }), { actions: (a) => [a.flow('go', { label: 'Go', steps: [{ call: 'nope' }] })] })
    expect(start([missing])).toThrow('no function "nope"')
  })

  it('refuse an Action of no record that names neither a resource nor an action of the page', () => {
    expect(() => page('lost', Page({ title: 'x', children: Action({ name: 'nothing' }) }))).toThrow('or declare it with page(..., { actions })')
  })
})

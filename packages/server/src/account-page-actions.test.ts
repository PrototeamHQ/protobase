import { Kysely, DummyDriver, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely'
import { describe, expect, it } from 'vitest'
import { Action, Page, Text, page } from '@protobase/layout'
import { f, resource } from '@protobase/schema'
import { as, testAuthenticator } from '../../../test-support/server'
import { createAdmin } from './create-admin'
import { defineFunction } from './functions/define-function'

// The app's own account page, with an action of its own that calls an API function
const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly() }).primaryKey((r) => r.id)
const db = new Kysely<never>({ dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => new DummyDriver(), createIntrospector: (d) => new PostgresIntrospector(d), createQueryCompiler: () => new PostgresQueryCompiler() } })
const account = (call: string) =>
  page('account', Page({ title: 'Account', children: [Text({ children: 'Your data' }), Action({ name: 'export_data' })] }), {
    actions: (a) => [a.flow('export_data', { label: 'Export my data', steps: [{ call }] })],
  })
const functions = { 'export-data': defineFunction({}, () => new Response('{}')) }

describe("the app's own account page", () => {
  it('stops startup on an action that calls a function the app does not have, as another page does', () => {
    expect(() => createAdmin({ resources: [notes], pages: [account('no-such-function')], db, authenticate: testAuthenticator, functions })).toThrow(/no-such-function/)
  })

  it('serves its own actions with the button that places them, as another page does', async () => {
    const app = createAdmin({ resources: [notes], pages: [account('export-data')], db, authenticate: testAuthenticator, functions })
    const body = await (await app.request('/api/meta', { headers: as(1, 'viewer') })).json()
    expect(body.account.actions.map((action: { name: string }) => action.name)).toEqual(['export_data'])
    expect(JSON.stringify(body.account.tree)).toContain('"name":"export_data"')
  })
})

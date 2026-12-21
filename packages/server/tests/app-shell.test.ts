import { Kysely } from 'kysely'
import { beforeAll, describe, expect, it } from 'vitest'
import { CopyButton, Dialog, FunctionData, Input, Show, Text, dialog, shell } from '@protobase/layout'
import { defineRoles, f, resource, view } from '@protobase/schema'
import { createAdmin } from '../src/create-admin'
import { defineFunction } from '../src/functions/define-function'
import { defineServerPlugin } from '../src/plugins/server/server-plugin'
import { signTestToken, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb, type SnapshotDb } from '../../../test-support/sql-snapshot'

// A hosting platform's plugin, loaded into every app it hosts, as a platform keeps guests' apps: a session fact tells a
// guest's session by its address, a shell action takes the guest to keep their app through the platform, the sign-in
// page comes filled in with a demo account and redeems a guest's link code, and a banner tells a guest what they are
// using. The app adds a top-bar tree of its own. None of it runs in the browser but the shell's built-in blocks.

const notes = resource('notes')
  .table('notes')
  .fields({ id: f.integer().readOnly(), title: f.text() })
  .primaryKey((r) => r.id)

const roles = defineRoles({ member: ['notes.read'], anonymous: [{ 'notes.read': ['title'] }] })

const hosting = defineServerPlugin({
  name: 'hosting',
  contribute: () => ({
    sessionFacts: { guest: (session) => (session.anonymous ? undefined : (session.user.email?.endsWith('@guest.example.com') ?? false)) },
    functions: {
      'hosting-keep-app': defineFunction({ roles: ['member'] }, async () => Response.json({ url: 'https://platform.example.com/keep?claim=one-time' })),
      'hosting-redeem': defineFunction({ public: true }, async (request) => {
        const { code, path } = (await request.json()) as { code: string; path: string }
        return Response.json({ url: `https://platform.example.com/access?code=${code}&path=${encodeURIComponent(path)}` })
      }),
    },
    shell: shell({
      banner: Show({ when: '@session.guest = true', children: Text({ children: 'This app was built without an account.' }) }),
      actions: (a) => [
        a.flow('keep_app', { label: 'Sign in to keep this app', when: '@session.guest = true', steps: [{ call: 'hosting-keep-app', name: 'claim' }, { go: '{{@data.claim.url}}' }] }),
        a.link('use_template', { label: 'Use this template', href: 'https://platform.example.com/templates/notes' }),
      ],
      signIn: {
        prefill: { email: 'demo@example.com', password: 'demo-password' },
        redeem: { param: 'access', function: 'hosting-redeem' },
        notice: { text: 'This is a demo: sign in with the account filled in.', links: [{ label: 'Use this template', href: 'https://platform.example.com/templates/notes' }] },
      },
    }),
  }),
})

const appShell = shell({ topBar: Show({ when: '@user.roles:"member"', children: Text({ children: 'Members' }) }) })

// One database for every app: none of these tests query it.
let pg: SnapshotDb
beforeAll(async () => {
  pg = await openSnapshotDb('empty')
})
const db = () => new Kysely<any>({ dialect: pg.dialect })

const app = () =>
  createAdmin({ resources: [notes], views: [view<typeof notes>('notes')], shell: appShell, db: db(), authenticate: testAuthenticator, serverPlugins: [{ plugin: hosting, source: '/srv/plugins/hosting.mjs' }], options: { roles } })

const bearer = (email: string) => ({ authorization: `Bearer ${signTestToken({ roles: ['member'], email })}` })
const metaFor = async (headers: Record<string, string> = {}) => (await app().request('/api/meta', { headers })).json()

describe("the app's shell", () => {
  it("serves a guest the plugin's action and banner, decided from their session", async () => {
    const body = await metaFor(bearer('ana@guest.example.com'))
    expect(body.reader.facts).toEqual({ guest: true })
    expect(body.shell.actions.map((action: { name: string }) => action.name)).toEqual(['keep_app', 'use_template'])
    expect(body.shell.actions[0]).not.toHaveProperty('when')
    expect(body.shell.banner[0].tree.children).toHaveLength(1)
    expect(body.shell.topBar[0].tree).toMatchObject({ type: 'Show', children: [{ type: 'Text' }] })
  })

  it('leaves the guest-only parts out for anyone else', async () => {
    const body = await metaFor(bearer('bo@example.com'))
    expect(body.reader.facts).toEqual({ guest: false })
    expect(body.shell.actions.map((action: { name: string }) => action.name)).toEqual(['use_template'])
    expect(body.shell).not.toHaveProperty('banner')
  })

  it('gives a visitor no fact, and no action whose calls they may not make', async () => {
    const body = await metaFor()
    expect(body.reader).not.toHaveProperty('facts')
    expect(body.shell).toEqual({ actions: [expect.objectContaining({ name: 'use_template' })] })
  })

  it("runs the shell flow's call on the server, which answers where to go", async () => {
    const response = await app().request('/api/functions/hosting-keep-app', { method: 'POST', headers: bearer('ana@guest.example.com') })
    expect(await response.json()).toEqual({ url: 'https://platform.example.com/keep?claim=one-time' })
  })

  it('redeems a link code without a session', async () => {
    const response = await app().request('/api/functions/hosting-redeem', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'abc', path: '/notes' }) })
    expect(await response.json()).toEqual({ url: 'https://platform.example.com/access?code=abc&path=%2Fnotes' })
  })
})

describe('the shell at startup', () => {
  const start = (given: ReturnType<typeof shell>, extra: Partial<Parameters<typeof createAdmin>[0]> = {}) =>
    () => createAdmin({ resources: [notes], views: [view<typeof notes>('notes')], shell: given, db: db(), authenticate: testAuthenticator, options: { roles }, ...extra })

  it('stops on a condition that reads a session fact nobody declares', () => {
    expect(start(shell({ banner: Show({ when: '@session.guest = true', children: Text({ children: 'Guest' }) }) }))).toThrow('The shell: @session.guest is no session fact the app or its plugins declare')
  })

  it("stops on an action whose condition reads a record, and on a flow's dialog the app does not have", () => {
    expect(start(shell({ actions: (a) => [a.link('open', { label: 'Open', href: 'https://example.com', when: "title = 'a'" })] }))).toThrow('action "open": "when" names "title", but a shell action is on no record')
    expect(start(shell({ actions: (a) => [a.flow('ask', { label: 'Ask', steps: [{ dialog: 'question' }] })] }))).toThrow('no dialog "question"')
    expect(start(shell({ actions: (a) => [a.link('open', { label: 'Open', href: 'https://example.com', when: '@user.roles:"member"', otherwise: 'disable', reason: 'Members only' })] }))).toThrow('it is never shown disabled')
    expect(start(shell({ actions: (a) => [a.flow('send', { label: 'Send', steps: [{ call: 'missing', body: { id: '{{id}}' } }] })] }))).toThrow(/no function "missing"[\s\S]*"\{\{id\}\}" reads a record's field, but the flow runs on no record/)
  })

  it("stops on a read of a function the app does not have, a when that reads no read of the shell's, and a dialog that reads a record", () => {
    expect(start(shell({ data: { billing: { function: 'missing' } } }))).toThrow('data "billing": reads "missing", which is no API function of the app')
    expect(start(shell({ actions: (a) => [a.link('open', { label: 'Open', href: 'https://example.com', when: '@data.billing.payer = true' })] }))).toThrow('"when" names "@data.billing.payer"')
    const reading = dialog('reading', Dialog({ title: '{{title}}', children: Text({ children: 'x' }) }))
    expect(start(shell({ actions: (a) => [a.flow('read', { label: 'Read', steps: [{ dialog: 'reading' }] })] }), { dialogs: [reading] })).toThrow('dialog "reading" of a shell action')
  })

  it('stops on a code to redeem with a function that is missing or not public', () => {
    expect(start(shell({ signIn: { redeem: { param: 'access', function: 'redeem' } } }))).toThrow('calls "redeem", which is no API function of the app')
    expect(start(shell({ signIn: { redeem: { param: 'access', function: 'redeem' } } }), { functions: { redeem: defineFunction(async () => Response.json({})) } })).toThrow('which is not public, so nobody signed out can call it')
  })
})

describe('a shell that reads functions and opens dialogs', () => {
  const functions = {
    'app-billing': defineFunction({ roles: ['member'] }, async () => Response.json({ payer: true, plan: null })),
    'app-checkout': defineFunction({ roles: ['member'] }, async (request) => Response.json({ url: `https://pay.example.com/${((await request.json()) as { plan: string }).plan}` })),
    'template-steps': defineFunction({ roles: ['member'] }, async () => Response.json({ command: 'npm create protobase my-notes' })),
  }
  const plans = dialog('plans', Dialog({ title: 'Choose a plan', children: Input({ name: 'plan', label: 'Plan' }) }))
  const steps = dialog('template', Dialog({ title: 'Use this template', children: FunctionData({ name: 'steps', function: 'template-steps', children: CopyButton({ value: '{{command}}', label: 'Copy the command' }) }) }))
  const billing = shell({
    data: { billing: { function: 'app-billing' } },
    banner: Show({ when: '@data.billing.payer = true', children: Text({ children: 'You pay for this workspace' }) }),
    actions: (a) => [
      a.flow('upgrade', { label: 'Upgrade', when: '@data.billing.payer = true AND @user.roles:"member"', steps: [{ dialog: 'plans' }, { call: 'app-checkout', name: 'checkout', body: { plan: '{{@form.plan}}' } }, { go: '{{@data.checkout.url}}' }] }),
      a.flow('use_template', { label: 'Use this template', steps: [{ dialog: 'template' }] }),
    ],
  })
  const served = () => createAdmin({ resources: [notes], views: [view<typeof notes>('notes')], shell: billing, dialogs: [plans, steps], functions, db: db(), authenticate: testAuthenticator, options: { roles } })

  it("serves the reads, the dialogs on no record, and the condition on a read for the page to decide", async () => {
    const body = await (await served().request('/api/meta', { headers: bearer('bo@example.com') })).json()
    expect(body.shell.data).toEqual({ billing: { function: 'app-billing' } })
    expect(body.shell.actions.map((action: { name: string }) => action.name)).toEqual(['upgrade', 'use_template'])
    expect(body.shell.actions[0].when).toBe('@data.billing.payer = true AND @user.roles:"member"')
    expect(body.shell.banner[0].tree).toMatchObject({ type: 'Show', props: { when: '@data.billing.payer = true' } })
    expect(body.dialogs.map((entry: { name: string; resource?: string }) => [entry.name, entry.resource])).toEqual([['plans', undefined], ['template', undefined]])
    expect(body.dialogs[1].reads.functions).toEqual([expect.objectContaining({ name: 'steps', function: 'template-steps' })])
  })

  it('gives a visitor, who may call none of the functions, neither the reads nor what reads them', async () => {
    const body = await (await served().request('/api/meta')).json()
    expect(body.shell).toEqual({ actions: [expect.objectContaining({ name: 'use_template' })] })
    expect(body.dialogs).toEqual([{ name: 'template', tree: { type: 'Dialog', props: { title: 'Use this template' }, children: [] }, reads: { reads: [], outside: [] } }])
  })
})

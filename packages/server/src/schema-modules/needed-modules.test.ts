import { describe, expect, it } from 'vitest'
import { f, resource, syncSource, type ViewModel } from '@protobase/schema'
import { settingsStoreNames } from '../better-auth/store/offline/settings-names'
import { builtInResources } from '../built-in-resources'
import { neededModules, type ModuleApp } from './needed-modules'
import { noInput } from './schema-module'

const tickets = resource('tickets').table('tickets').fields({ id: f.integer(), title: f.text() }).primaryKey((r) => r.id)
const ids = (app: ModuleApp) => Object.keys(neededModules(app))
const app = (models: ModuleApp['models'], rest: Partial<ModuleApp> = {}): ModuleApp => ({ models, views: [], jobs: [], signIn: false, ...rest })

describe('neededModules', () => {
  it('migrates jobs and lists failures for a sync with no other jobs', () => {
    const source = syncSource({ name: 'tracker', url: 'https://tracker.test', every: '1 minute' })
    // The builder enables history too. Isolate the sync dependency in the model.
    const { history: _, ...model } = resource('tickets').table('tickets').fields({ id: f.integer().readOnly(), external_id: f.text().optional().readOnly(), title: f.text().readOnly() }).primaryKey((r) => r.id)
      .sync(source, { path: 'tickets', rows: 'rows', key: { from: 'id', into: 'external_id' }, everything: () => ({}), changed: () => ({}), map: { title: 'title' } }).toModel()
    expect(ids(app([model]))).toEqual(['jobs', 'sync'])
    expect(builtInResources({ models: [model], jobs: [] }).resources.map((r) => r.toModel().name)).toContain('failed_jobs')
  })

  it('migrates jobs and lists failures for personal mail verification alone', () => {
    expect(ids(app([], { signIn: true, senderVerification: true }))).toEqual(['jobs', 'limits'])
    expect(builtInResources({ models: [], jobs: [], senderVerification: true }).views.map((v) => v.toModel().resource)).toEqual(['failed_jobs'])
  })

  it('needs the consent records for an app that keeps its own', () => {
    expect(ids(app([tickets.toModel()], { consentRecords: true }))).toEqual(['consent'])
    expect(ids(app([tickets.toModel()], { consentRecords: false }))).toEqual([])
  })

  it('needs the jobs schema for jobs of the app, comments, AI fields and time rollups, which jobs serve', () => {
    expect(ids(app([tickets.toModel()]))).toEqual([])
    expect(ids(app([tickets.toModel()], { jobs: [{}] }))).toEqual(['jobs'])
    expect(ids(app([tickets.comments().toModel()]))).toEqual(['jobs', 'comments'])
    const summarised = resource('tickets').table('tickets').fields({ id: f.integer(), title: f.text(), summary: f.text().optional().ai({ prompt: 'Sum up {{title}}' }) }).primaryKey((r) => r.id)
    expect(ids(app([summarised.toModel()]))).toEqual(['jobs'])
    const thread = resource('thread').table('thread').fields({ id: f.text() }).primaryKey((r) => r.id).live({ reads: ['tickets'] })
    // A resource live from others captures nothing; without sign-in, the relay can still serve its visitors.
    expect(ids(app([tickets.toModel(), thread.toModel()]))).toEqual(['jobs', 'realtime_broadcasts', 'live_access'])
    const readings = resource('readings').table('readings').fields({ id: f.bigint().readOnly(), taken_at: f.timestamp() }).primaryKey((r) => r.id)
    const hourly = resource('readings_hourly').table('readings_hourly').bucketsOf(readings, { time: (r) => r.taken_at, every: 'hour', by: () => [], late: '2 hours' })
    expect(ids(app([readings.toModel(), hourly.toModel()]))).toEqual(['jobs', 'computed'])
  })

  it('needs the rollups and formulas module for rollup and formula fields and time rollups, with their objects by field and rollup', () => {
    const orders = resource('orders').table('orders').fields({ id: f.integer(), total: f.integer().rollup({ from: 'lines', via: 'order_id', fn: 'sum', field: 'amount' }) }).primaryKey((r) => r.id)
    const lines = resource('lines').table('sales.lines').fields({ id: f.integer(), order_id: f.relation('orders'), amount: f.integer().formula('id * 2') }).primaryKey((r) => r.id)
    const computed = neededModules(app([orders.toModel(), lines.toModel()])).computed!
    expect(Object.keys(neededModules(app([orders.toModel(), lines.toModel()])))).toEqual(['computed'])
    expect(Object.fromEntries(Object.entries(computed.resources).map(([name, entries]) => [name, Object.fromEntries(Object.entries(entries).map(([key, { table, column }]) => [key, { table, column }]))]))).toEqual({
      rollup_columns: { 'orders.total': { table: { name: 'orders' }, column: 'total' } },
      formulas: { 'lines.amount': { table: { schema: 'sales', name: 'lines' }, column: 'amount' } },
      rollups: { 'orders.total': { table: { name: 'orders' }, column: 'total' } },
      time_rollups: {},
    })
    expect(ids(app([tickets.toModel()]))).not.toContain('computed')
  })

  it('needs the derived schema for derived values, with each by its name across resources, and the schemas of user tables with userTables', () => {
    const notes = resource('notes').table('notes').fields({ id: f.integer(), summary: f.text().optional().readOnly() }).primaryKey((r) => r.id).derived('summary', { into: (r) => r.summary, reads: [] })
    const needed = neededModules(app([notes.toModel()]))
    expect(Object.keys(needed)).toEqual(['jobs', 'changes', 'derived'])
    expect(needed.derived).toEqual({ names: {}, resources: { values: { 'notes.summary': { table: { name: 'notes' }, input: 'notes.summary' } } } })
    expect(ids(app([], { userTables: true }))).toEqual(['user_tables'])
    expect(ids(app([tickets.toModel()]))).not.toContain('derived')
  })

  it('needs the jobs schema for webhooks, workflows, notifications and mail feedback, whose events a job dispatches, and their own tables', () => {
    expect(ids(app([], { webhooks: {} }))).toEqual(['jobs', 'webhooks'])
    expect(ids(app([], { workflows: {} }))).toEqual(['jobs', 'workflows', 'limits'])
    expect(ids(app([], { forms: true }))).toEqual(['limits'])
    expect(ids(app([], { notifications: {} }))).toEqual(['jobs', 'notification_devices', 'notification_history'])
    expect(ids(app([], { mailFeedback: true }))).toEqual(['jobs', 'mail_feedback', 'changes'])
    expect(ids(app([], { unsubscribe: true }))).toEqual(['unsubscribes'])
  })

  it('needs the schema change messages with events.stream, in the schema events names, and not without it', () => {
    expect(neededModules(app([], { events: { schema: 'events', stream: true } })).change_stream).toEqual({ names: { schema: 'events' }, resources: {} })
    expect(ids(app([], { events: { stream: false } }))).toEqual([])
    expect(ids(app([]))).toEqual([])
  })

  it("needs an option's own tables as a module of their own while the option is on, under the schema the config names", () => {
    const webhooks = neededModules(app([], { webhooks: { schema: 'hooks', deliveryLog: true }, events: { schema: 'events' } }))
    expect(webhooks.webhooks).toEqual({ names: { schema: 'hooks', changes: 'events' }, resources: {} })
    expect(webhooks.webhook_delivery_log).toEqual({ names: { schema: 'hooks' }, resources: {} })
    const workflows = neededModules(app([], { workflows: { schema: 'flows', storage: {}, customSteps: true } }))
    expect(Object.keys(workflows)).toEqual(['jobs', 'workflows', 'workflow_storage', 'workflow_custom_steps', 'limits'])
    expect(workflows.workflow_custom_steps).toEqual({ names: { schema: 'flows' }, resources: {} })
  })

  it("names the notifications tables, their columns and the auth store's users they point at, and leaves out a table a store of the app's own replaces", () => {
    const store = settingsStoreNames({ tables: { user: { name: 'people' } }, generateUserId: 'uuid' })
    const targets = neededModules(app([], { notifications: { schema: 'push', devices: { columns: { token: 'address' } } }, signIn: true, authStore: store }))
    expect(targets.notification_devices!.names).toMatchObject({ schema: 'push', table: 'devices', users: '"auth"."people"', user_id_type: 'uuid', 'column.token': 'address', 'column.kind': 'kind' })
    expect(targets.notification_history!.names).toMatchObject({ schema: 'push', table: 'history', users: '"auth"."people"', user_id_type: 'uuid' })
    expect(neededModules(app([], { notifications: {} })).notification_devices!.names).toMatchObject({ users: '', user_id_type: 'text' })
    expect(ids(app([], { notifications: { store: {} as never } }))).toEqual(['jobs', 'notification_history'])
  })

  it("needs the relay, after the jobs schema its trigger enqueues on, for its channels, with sign-in and a live conversation resource whose page has members", () => {
    const view = { resource: 'tickets', record: { conversation: { resource: 'messages', field: 'ticket_id', sender: 'author_id', time: 'created_at', text: 'body', members: 'members' } } } as unknown as ViewModel
    const live = tickets.fields({ id: f.integer(), title: f.text(), members: f.json() }).live().toModel()
    const store = settingsStoreNames({})
    const relay = neededModules(app([live], { views: [view], signIn: true, authStore: store }))
    expect(Object.keys(relay)).toEqual(['jobs', 'changes', 'relay', 'realtime_broadcasts', 'live_access', 'limits'])
    expect(relay.relay!.names).toEqual({ sessions: '"auth"."session"', session_expires_at: '"expires_at"', revisions: '"auth"."token_revision"', revision: '"rev"' })
    expect(relay.relay!.resources.members!.tickets).toMatchObject({ table: { name: 'tickets' }, input: { resource: 'tickets', table: '"tickets"', key: 'id', members: 'members', deleted: '' } })
    // Without sign-in the relay serves the live resource's visitors, and needs nothing of the database.
    expect(ids(app([live], { views: [view] }))).toEqual(['jobs', 'changes', 'realtime_broadcasts', 'live_access'])
    expect(ids(app([tickets.fields({ id: f.integer(), members: f.json() }).toModel()], { views: [view], signIn: true, authStore: store }))).toEqual(['limits'])
  })

  it('needs the relay without channels for an app with sign-in and a live resource, whose sign-outs end its live tokens', () => {
    const relay = neededModules(app([tickets.live().toModel()], { signIn: true, authStore: settingsStoreNames({}) }))
    expect(Object.keys(relay)).toEqual(['jobs', 'changes', 'relay', 'realtime_broadcasts', 'live_access', 'limits'])
    expect(relay.relay!.resources).toEqual({ members: {} })
  })

  it("needs the relay for the channels the config declares, with no listed members, and nothing of it without the app's own sign-in", () => {
    expect(ids(app([tickets.toModel()]))).toEqual([])
    const declared = { realtime: { relay: { channels: { tickets: {} } } } }
    const relay = neededModules(app([tickets.toModel()], { ...declared, signIn: true, authStore: settingsStoreNames({}) }))
    expect(Object.keys(relay)).toEqual(['jobs', 'relay', 'realtime_broadcasts', 'live_access', 'limits'])
    expect(relay.relay!.resources).toEqual({ members: {} })
    expect(ids(app([tickets.toModel()], declared))).toEqual(['jobs', 'realtime_broadcasts', 'live_access'])
    expect(() => neededModules(app([tickets.toModel()], { ...declared, signIn: true }))).toThrow("relay needs the app's own sign-in (auth)")
  })

  it("checks a channel's mentions field against the captured resources only while the relay notices records", () => {
    const channels = { tickets: { mentions: 'tagged' } }
    const signedIn = { signIn: true, authStore: settingsStoreNames({}) }
    expect(Object.keys(neededModules(app([tickets.toModel()], { ...signedIn, realtime: { relay: { channels, notices: false } } })))).toContain('relay')
    expect(() => neededModules(app([tickets.toModel()], { ...signedIn, realtime: { relay: { channels } } }))).toThrow('realtime.relay.channels.tickets.mentions')
  })

  it("needs the statuses table under the schema status names, pointing at the auth store's users, and refuses status without sign-in", () => {
    const store = settingsStoreNames({ generateUserId: 'uuid' })
    expect(neededModules(app([], { status: { schema: 'presence' }, signIn: true, authStore: store })).status).toEqual({
      names: { schema: 'presence', table: 'statuses', users: '"auth"."user"', user_id_type: 'uuid' },
      resources: {},
    })
    expect(() => neededModules(app([], { status: {} }))).toThrow("status: {} needs the app's own sign-in")
  })

  it("needs the realtime_relay schema with several processes, and the channels schema with SQL's sends", () => {
    expect(ids(app([], { realtime: { processes: 'many' } }))).toEqual(['realtime_relay'])
    expect(ids(app([], { realtime: { sqlSends: true } }))).toEqual(['channel_sends'])
    expect(ids(app([], { realtime: { processes: 'one', sqlSends: false } }))).toEqual([])
  })

  it("needs the functions' privileges, last, with the Supabase-compatible API, and not without it", () => {
    expect(ids(app([], { supabaseApi: true, assistant: true }))).toEqual(['assistant', 'function_privileges'])
    expect(ids(app([], { supabaseApi: false }))).toEqual([])
  })

  it("needs the assistant schema, last, with the built-in assistant, whose conversations it keeps", () => {
    expect(ids(app([], { assistant: true }))).toEqual(['assistant'])
  })

  it('needs the calls schema with calls', () => {
    expect(ids(app([], { calls: {}, events: { schema: 'events' } }))).toEqual(['calls', 'limits'])
  })

  it('needs the change capture for captured resources, with their triggers by resource, and the history table for history, in the schema events names', () => {
    expect(neededModules(app([tickets.toModel()]))).toEqual({})
    const withEvents = tickets.events((e) => e.crud())
    const targets = neededModules(app([withEvents.toModel()], { events: { schema: 'events' } }))
    expect(Object.keys(targets)).toEqual(['jobs', 'changes'])
    expect(targets.jobs).toEqual(noInput)
    expect(targets.changes!.names).toEqual({ schema: 'events' })
    expect(targets.changes!.resources.triggers!.tickets).toMatchObject({ table: { name: 'tickets' } })
    expect(Object.keys(neededModules(app([withEvents.history().toModel()])))).toEqual(['jobs', 'changes', 'history'])
    expect(Object.keys(neededModules(app([tickets.live().toModel()])))).toEqual(['jobs', 'changes', 'realtime_broadcasts', 'live_access'])
  })

  it("keeps the triggers of a resource no longer captured only to follow it, and gives a captured resource's table to it alone", () => {
    const orders = resource('orders').table('tickets').fields({ id: f.integer() }).primaryKey((r) => r.id)
    const triggers = neededModules(app([tickets.events((e) => e.crud()).toModel(), orders.toModel(), resource('notes').table('notes').fields({ id: f.integer() }).primaryKey((r) => r.id).toModel()])).changes!.resources.triggers!
    expect(Object.keys(triggers)).toEqual(['tickets', 'notes'])
    expect(triggers.tickets!.kept).toBeUndefined()
    expect(triggers.notes!.kept).toBe(true)
    expect(() => neededModules(app([tickets.events((e) => e.crud()).toModel(), orders.events((e) => e.crud()).toModel()]))).toThrow('Not implemented: resources "tickets" and "orders" both have events or history on table "public"."tickets"')
    const qualified = resource('qualified').table('public.tickets').fields({ id: f.integer() }).primaryKey((r) => r.id).events((e) => e.crud())
    expect(() => neededModules(app([tickets.events((e) => e.crud()).toModel(), qualified.toModel()]))).toThrow('Not implemented: resources "tickets" and "qualified" both have events or history on table "public"."tickets"')
  })

  it('needs the limits schema for the rate limits of sign-in, public forms, calls and workflows, and not without them', () => {
    expect(ids(app([tickets.toModel()]))).not.toContain('limits')
    expect(ids(app([], { signIn: true }))).toEqual(['limits'])
    expect(ids(app([], { calls: {} }))).toContain('limits')
    expect(ids(app([], { workflows: {} }))).toContain('limits')
    expect(ids(app([tickets.toModel()], { forms: true }))).toEqual(['limits'])
  })

  it('needs the limits schema for an app with functions, whose TCP bridges keep their tokens there, even without sign-in', () => {
    expect(ids(app([], { functions: true }))).toEqual(['limits'])
    expect(ids(app([], { functions: false }))).toEqual([])
  })
})

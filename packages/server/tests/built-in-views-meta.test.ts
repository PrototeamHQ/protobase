import { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { effect, f, resource, syncSource } from '@protobase/schema'
import { createAdmin } from '../src/create-admin'
import { as, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb } from '../../../test-support/sql-snapshot'

// A resource with history, comments and an effect brings Failed jobs, Activity, Comments and Dead letters, one with a sync Sync issues and Sync log, the unsubscribe brings Unsubscribes and mail feedback Mail feedback; the events schema is renamed, which moves Activity's table.
const noteSync = effect.each({ name: 'note_sync', on: ['body'], delete: () => undefined })
const notes = resource('notes').table('notes').fields({ id: f.integer().readOnly(), body: f.text() }).primaryKey((r) => r.id).history().comments().effects([noteSync])
const crm = syncSource({ name: 'crm', label: 'CRM', url: 'https://crm.example.com', every: '1 minute' })
const contacts = resource('contacts').table('contacts').fields({ id: f.integer().readOnly(), external_id: f.text().optional().readOnly(), name: f.text().readOnly() }).primaryKey((r) => r.id)
  .sync(crm, { path: 'contacts', rows: 'rows', key: { from: 'id', into: 'external_id' }, everything: () => ({}), changed: () => ({}), map: { name: 'name' } })

let db: Kysely<any>
beforeAll(async () => {
  db = new Kysely<any>({ dialect: (await openSnapshotDb('empty')).dialect })
})
afterAll(async () => {
  await db.destroy()
})

describe('the views Protobase adds', () => {
  it('gives an admin Failed jobs, Activity, Comments, Dead letters, Sync issues, Sync log, Unsubscribes and Mail feedback in /meta, with their English texts', async () => {
    const app = createAdmin({ resources: [notes, contacts], db, authenticate: testAuthenticator, events: { schema: 'outbox' }, secret: 'test secret', unsubscribe: { appUrl: 'https://shop.example.com' }, mailFeedback: true })
    const meta = await (await app.request('/api/meta', { headers: as(undefined, 'admin') })).json()
    // The admin app's translations of these views stand on this answer.
    const shown = ['failed_jobs', 'record_history', 'record_comments', 'effect_dead_letters', 'sync_issues', 'sync_log', 'mail_unsubscribes', 'mail_feedback']
    expect(meta.views.map((model: { resource: string }) => model.resource)).toEqual(shown)
    const recorded = {
      resources: meta.resources.filter((model: { name: string }) => shown.includes(model.name)),
      views: meta.views.filter((model: { resource: string }) => shown.includes(model.resource)),
    }
    await expect(`${JSON.stringify(recorded, null, 2)}\n`).toMatchFileSnapshot('../../ui/src/app/testing/built-in-views-meta.json')
  })
})

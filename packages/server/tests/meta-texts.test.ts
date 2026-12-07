import { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Card, Page, Trans, localeTranslations, mergeTranslations, page, translations } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { createAdmin } from '../src/create-admin'
import { as, testAuthenticator } from '../../../test-support/server'
import { openSnapshotDb } from '../../../test-support/sql-snapshot'

const tasks = resource('tasks')
  .table('tasks')
  .fields({ id: f.integer().readOnly(), title: f.text(), status: f.enum(['open', 'done']) })
  .primaryKey((r) => r.id)

const texts = translations({
  en: { today: { title: 'Today', named: 'Today for {who}', open: '{count, plural, one {# open task} other {# open tasks}}', unused: 'Unused' }, resources: { tasks: { names: { singular: 'Task', plural: 'Tasks' }, fields: { status: { label: 'Status', values: { done: 'Done' } } } } } },
  nl: { today: { title: 'Vandaag', named: 'Vandaag voor {who}', open: '{count, plural, one {# open taak} other {# open taken}}', unused: 'Ongebruikt' }, resources: { tasks: { names: { singular: 'Taak', plural: 'Taken' }, fields: { status: { label: 'Staat', values: { done: 'Klaar' } } } } } },
})

const today = page('today', Page({ title: Trans({ i18nKey: 'today.title' }), children: Card({ title: Trans({ i18nKey: 'today.open', values: { count: 2 } }) }) }))
const tasksView = view<typeof tasks>('tasks').names({ singular: 'Task', plural: 'Tasks' }).fields((r) => ({ status: r.status.label('Status').valueLabels({ open: 'Open', done: 'Done' }) }))

let db: Kysely<any>
beforeAll(async () => {
  const pg = await openSnapshotDb('empty')
  await pg.exec('create table tasks (id integer generated always as identity primary key, title text not null, status text not null)')
  db = new Kysely({ dialect: pg.dialect })
})
afterAll(async () => {
  await db.destroy()
})

const admin = (locale?: 'en' | 'nl') => createAdmin({ resources: [tasks], views: [tasksView], pages: [today], translations: texts, db, authenticate: testAuthenticator, ...(locale && { options: { locale } }) })

const metaIn = async (app: ReturnType<typeof admin>, language: string) => {
  const answer = await app.request('/api/meta', { headers: { ...as(1, 'admin'), 'accept-language': language } })
  return { body: await answer.json(), version: answer.headers.get('x-meta-version') }
}

describe("the app's texts in /meta", () => {
  it("serve the reader's language, only the messages their pages name, and the page titles and labels in it", async () => {
    const { body } = await metaIn(admin(), 'nl-BE, en;q=0.5')
    expect(body.texts).toEqual({ locale: 'nl', messages: { 'today.title': 'Vandaag', 'today.open': '{count, plural, one {# open taak} other {# open taken}}' } })
    expect(body.pages[0].title).toBe('Vandaag')
    const shown = body.views.find((entry: { resource: string }) => entry.resource === 'tasks')
    expect(shown.names).toEqual({ singular: 'Taak', plural: 'Taken' })
    expect(shown.fields.status).toMatchObject({ label: 'Staat', valueLabels: { open: 'Open', done: 'Klaar' } })
  })

  it("fall back to English, keep to the app's own language, and move the meta version with the language", async () => {
    expect((await metaIn(admin(), 'fr')).body.texts.locale).toBe('en')
    expect((await metaIn(admin('en'), 'nl')).body.texts.locale).toBe('en')
    const app = admin()
    expect((await metaIn(app, 'nl')).version).not.toBe((await metaIn(app, 'en')).version)
  })

  it("name a page by its title's message with the title's values", async () => {
    const named = page('named', Page({ title: Trans({ i18nKey: 'today.named', values: { who: 'Sam' } }) }))
    const app = createAdmin({ resources: [tasks], pages: [named], translations: texts, db, authenticate: testAuthenticator })
    expect((await metaIn(app as never, 'nl')).body.pages[0].title).toBe('Vandaag voor Sam')
  })

  it('refuse to start when a page names a key the texts lack', () => {
    const broken = page('broken', Page({ title: Trans({ i18nKey: 'today.nope' }) }))
    expect(() => createAdmin({ resources: [tasks], pages: [broken], translations: texts, db, authenticate: testAuthenticator })).toThrow(/no language has "today.nope"/)
  })
})

describe('one namespace of the app\'s texts', () => {
  const namespaced = mergeTranslations([texts, localeTranslations({ en: { invoices: { send: { title: 'Send {number}' } } }, nl: { invoices: { send: { title: 'Verstuur {number}' } } } })])!
  const app = () => createAdmin({ resources: [tasks], translations: namespaced, db, authenticate: testAuthenticator })

  it("serves every message of the namespace in the reader's language, and 404 for one the texts lack", async () => {
    const answer = await app().request('/api/meta/texts/invoices', { headers: { ...as(1, 'admin'), 'accept-language': 'nl' } })
    expect(await answer.json()).toEqual({ locale: 'nl', messages: { 'invoices:send.title': 'Verstuur {number}' } })
    expect((await app().request('/api/meta/texts/orders', { headers: as(1, 'admin') })).status).toBe(404)
  })
})

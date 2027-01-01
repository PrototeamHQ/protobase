import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { appAt, sqlOf } from './synced-app'
import { withApp } from './with-app'

const told = { notifications: true }

describe.skipIf(!(await postgresTemplateReady('jobs')))('whoever made a change that waits for a person', () => {
  const { open, openWithContact } = withApp()

  it('is told once of all the fields of a record that someone changed there too', async () => {
    const { app, crm, theirs, id } = await openWithContact({}, told)
    await app.save(id, { score: 2, phone: '2' })
    crm.update('contacts', theirs.id, { score: 10, phone: '3' })
    await app.settled()
    await app.poll()
    await app.poll()
    expect(await app.notifications()).toEqual([{ user_id: 'user-ada', title: 'Phone and Score: also changed in CRM', body: 'These were changed in CRM too. Open the record to choose which value stays.' }])
  })

  it('is told why a value was refused, and again when the next one is', async () => {
    const { app, id } = await openWithContact({ refuses: () => ({ field: 'score', why: 'A score is at most 100' }) }, told)
    await app.save(id, { score: 500 })
    await app.settled()
    const refused = { user_id: 'user-ada', title: 'CRM rejected your change of Score', body: 'A score is at most 100. Open the record to correct it.' }
    expect(await app.notifications()).toEqual([refused])
    await app.save(id, { score: 400 }, 'user-ben')
    await app.settled()
    expect(await app.notifications()).toEqual([refused, { ...refused, user_id: 'user-ben' }])
  })

  it('is told of refusals too long for a notification, which are whole on the record', async () => {
    const reason = (letter: string) => letter.repeat(900)
    const { app, id } = await openWithContact({ refuses: () => ({ why: 'No' }) }, { ...told, refusal: () => ({ reason: 'No', fields: { score: reason('a'), phone: reason('b'), email: reason('c') } }) })
    await app.save(id, { score: 500, phone: '2', email: 'two@crm.test' })
    await app.settled()
    expect((await app.recordSync(id)).items.map((one: { reason: string }) => one.reason)).toEqual([reason('c'), reason('b'), reason('a')])
    expect(await app.notifications()).toEqual([{ user_id: 'user-ada', title: 'CRM rejected your change of Email, Phone, and Score', body: `${reason('a')}. ${reason('b')}. ${reason('c')}`.slice(0, 2048) }])
  })

  it('is told of each person\'s own changes only', async () => {
    const { app, crm, theirs, id } = await openWithContact({}, told)
    await app.save(id, { score: 2 }, 'user-ada')
    await app.save(id, { phone: '2' }, 'user-ben')
    crm.update('contacts', theirs.id, { score: 10, phone: '3' })
    await app.settled()
    expect((await app.notifications()).map((one) => [one.user_id, one.title]).sort()).toEqual([['user-ada', 'Score: also changed in CRM'], ['user-ben', 'Phone: also changed in CRM']])
  })

  it('is not told of what a setting decides, nor of a change that goes through', async () => {
    const { app, crm, theirs, id } = await openWithContact({}, { ...told, conflict: 'ours' })
    await app.save(id, { score: 2, phone: '2' })
    crm.update('contacts', theirs.id, { score: 10 })
    await app.settled()
    await app.poll()
    expect(crm.records.contacts.get(theirs.id)).toMatchObject({ score: 2, phone: '2' })
    expect(await app.notifications()).toEqual([])
  })

  it('is told with a link to the record, and without one where that is too long for a notification', async () => {
    const { app, id } = await openWithContact({ refuses: () => ({ field: 'score', why: 'No' }) }, { ...told, keyAs: 'text', origin: appAt })
    const links = async () => (await app.all(sqlOf('select url from notifications.history order by created_at'))).map((one) => one.url)
    const path = (key: unknown) => `contacts/${encodeURIComponent(String(key))}`
    await app.ask('PATCH', path(id), { score: 2 })
    await app.settled()
    expect(await links()).toEqual([`${appAt}/${path(id)}`])
    const long = '\u4e2d'.repeat(230)
    await app.all(sqlOf(`update contacts set score = 1; update contacts set id = '${long}'`))
    await app.ask('PATCH', path(long), { score: 3 })
    await app.settled()
    expect(await app.issues()).toMatchObject([{ kind: 'invalid', field: 'score' }])
    expect(await links()).toEqual([`${appAt}/${path(id)}`, null])
  })

  it('is told what is true of a record the source did not make too, when they may not make it', async () => {
    const app = await open({ forbids: () => ({ why: 'You may not add contacts' }) }, told)
    await app.poll()
    await app.add({ score: 3 })
    await app.settled()
    expect(await app.notifications()).toEqual([{ user_id: 'user-ada', title: 'CRM does not let you change Score', body: 'You may not add contacts. Your change is not saved there.' }])
  })
})

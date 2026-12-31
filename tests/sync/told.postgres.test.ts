import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { withApp } from './with-app'

const told = { notifications: true }

describe.skipIf(!(await postgresTemplateReady('jobs')))('whoever made a change that waits for a person', () => {
  const { openWithContact } = withApp()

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
})

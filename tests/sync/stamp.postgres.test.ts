import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { appAt, sqlOf } from './synced-app'
import { withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('a link to our change in the record of an outside system', () => {
  const { open, openWithContact } = withApp()

  it('opens the last change sent, which alone the history gives for it, and names nobody', async () => {
    const { app, crm, theirs, id } = await openWithContact({}, { stamp: true, users: true })
    await app.save(id, { phone: '2' })
    await app.settled()
    const link = crm.records.contacts.get(theirs.id)!.internal
    const change = new RegExp(`^${appAt}/contacts/${id}\\?change=(\\d+)$`).exec(link)?.[1]
    expect(await app.history(id, `?transaction=${change}`)).toMatchObject([{ operation: 'update', changed: ['phone'], before: { phone: '1' }, after: { phone: '2' } }])
    expect((await app.log()).map((one) => one.record_url)).toEqual([link, link])
    await expect(app.history(id, '?transaction=9999999999999999999')).rejects.toThrow('400')
  })

  it('opens the last change that is in the request, not one that waits for the record it points to', async () => {
    const { app, crm, theirs, id } = await openWithContact({ failsWrites: true }, { stamp: true })
    await app.save(id, { phone: '2' })
    await app.settled()
    const [{ id: company }] = await app.all(sqlOf(`insert into companies (name) values ('Only here') returning id`)) as [{ id: number }]
    await app.save(id, { company_id: company })
    await app.settled()
    crm.behaviour.failsWrites = false
    await app.poll()
    const change = /change=(\d+)$/.exec(crm.records.contacts.get(theirs.id)!.internal)?.[1]
    expect(await app.history(id, `?transaction=${change}`)).toMatchObject([{ changed: ['phone'] }])
  })

  it('opens it where the address of the app is given with a slash at its end', async () => {
    const { app, crm, theirs, id } = await openWithContact({}, { stamp: true, origin: `${appAt}/` })
    await app.save(id, { phone: '2' })
    await app.settled()
    expect(crm.records.contacts.get(theirs.id)!.internal).toContain(`${appAt}/contacts/${id}?change=`)
  })

  it('is also in a record made here', async () => {
    const app = await open({}, { stamp: true })
    await app.poll()
    const id = await app.add({ score: 1 })
    await app.settled()
    expect(app.crm.writes()[0]!.body.internal).toContain(`${appAt}/contacts/${id}?change=`)
  })

  it('is no news here when a poll brings it, or when someone there changes it', async () => {
    const { app, crm, theirs, id } = await openWithContact({}, { stamp: true })
    await app.save(id, { phone: '2' })
    await app.settled()
    await app.poll()
    const before = await app.history(id)
    crm.update('contacts', theirs.id, { internal: 'mine now' })
    await app.poll()
    expect(await app.history(id)).toEqual(before)
    expect(crm.writes()).toHaveLength(1)
  })

  it('refuses to start when the map reads what it writes', async () => {
    await expect(open({}, { stamp: true, map: { score: 'score', email: 'internal' } })).rejects.toThrow('"email" is read from "internal", which the stamp of "crm" writes')
  })
})

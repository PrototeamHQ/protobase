import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { equal, sqlOf } from './synced-app'
import { wait, withApp } from './with-app'

/** Fields of a synced resource that its map does not name: `note`, and `local_status`, which has a default. */
describe.skipIf(!(await postgresTemplateReady('jobs')))('fields of a synced resource that are only ours', () => {
  const { open, openWithContact } = withApp()

  it('keep their values through the first read of everything, a poll, a recheck and a changed map', async () => {
    const app = await open({}, { pageSize: 5, recheck: '1 second' })
    const { crm } = app
    const [known, changed, ...others] = Array.from({ length: 12 }, () => crm.create('contacts', {}))
    await app.all(sqlOf(`insert into contacts (external_id, name, score, note, local_status) values ('${known!.id}', 'Old name', 0, 'from before', 'parked')`))
    const internal = async (id: string) => {
      const { note, local_status } = await app.contact(id)
      return { note, local_status }
    }
    await app.poll()
    expect(await app.differences()).toEqual(equal(12))
    expect(await internal(changed!.id)).toEqual({ note: null, local_status: 'open' })
    await app.save((await app.contact(changed!.id)).id, { note: 'call back', local_status: 'waiting' })
    const kept = async () => expect([await internal(known!.id), await internal(changed!.id)]).toEqual([{ note: 'from before', local_status: 'parked' }, { note: 'call back', local_status: 'waiting' }])
    crm.update('contacts', changed!.id, { score: 8 })
    crm.behaviour.hiddenDeletes = true
    crm.remove('contacts', others[0]!.id)
    await wait(1100)
    await app.poll()
    expect(await app.differences()).toEqual(equal(11))
    await kept()
    await app.restart({ map: { name: { from: (row) => row.first }, email: 'email', phone: 'phone', score: 'score' } })
    await app.poll()
    expect((await app.contact(changed!.id)).name).toBe('F')
    await kept()
    expect(crm.writes()).toEqual([])
  })

  it('ask nothing of the source when changed, and stay here when saved together with a synced field, which alone is sent', async () => {
    const { app, crm, theirs, id } = await openWithContact()
    const asked = crm.requests.length
    await app.save(id, { note: 'call back', local_status: 'waiting' })
    await app.settled()
    expect(await app.pending()).toEqual([])
    expect(crm.requests).toHaveLength(asked)
    await app.save(id, { note: 'called', phone: '2' })
    await app.settled()
    expect(crm.writes()).toMatchObject([{ method: 'PATCH', path: `/contacts/${theirs.id}`, body: { phone: '2' } }])
    expect(Object.keys(crm.writes()[0]!.body)).toEqual(['phone'])
    await app.poll()
    expect(await app.contact(theirs.id)).toMatchObject({ note: 'called', phone: '2', local_status: 'waiting' })
  })
})

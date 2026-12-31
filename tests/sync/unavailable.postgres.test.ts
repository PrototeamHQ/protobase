import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('sending to an outside system that does not work', () => {
  const { open, openWithContact } = withApp()

  it('sends a change it answered with 500 again only after a poll worked', async () => {
    const { app, crm, theirs, id } = await openWithContact({ failsWrites: true })
    await app.save(id, { phone: '2' })
    await app.settled()
    expect(crm.writes()).toHaveLength(1)
    expect(await app.recordSync(id)).toMatchObject({ held: true, items: [{ field: 'phone', state: 'waiting', reason: null }] })
    // Another change does not try it either.
    await app.save(id, { score: 3 })
    await app.settled()
    crm.behaviour.failsWrites = false
    await app.settled()
    expect(crm.writes()).toHaveLength(1)
    await app.poll()
    expect(crm.records.contacts.get(theirs.id)).toMatchObject({ phone: '2', score: 3 })
    expect(crm.writes()).toHaveLength(2)
    expect((await app.recordSync(id)).held).toBe(false)
    expect(await app.issues()).toEqual([])
  })

  it('does not send a held change that conflicts with what the poll brought', async () => {
    const { app, crm, theirs, id } = await openWithContact({ failsWrites: true })
    await app.save(id, { phone: '2' })
    await app.settled()
    crm.behaviour.failsWrites = false
    crm.update('contacts', theirs.id, { phone: '9' })
    await app.poll()
    expect(crm.writes()).toHaveLength(1)
    expect(await app.issues()).toMatchObject([{ kind: 'conflict', field: 'phone', source_value: '9', reason: null }])
  })

  it('holds everything while its token does not work, tells the admins once, and sends it all when it does', async () => {
    const { app, crm, theirs, id } = await openWithContact({}, { notifications: true })
    crm.behaviour.tokenRevoked = true
    await app.save(id, { phone: '2' })
    await app.settled()
    await app.poll()
    await app.save(id, { score: 4 })
    await app.poll()
    await app.poll()
    expect((await app.pending()).map((one) => [one.field, one.state])).toEqual([['phone', 'waiting'], ['score', 'waiting']])
    expect(await app.notifications()).toEqual([{ user_id: 'user-admin', title: 'The connection with CRM stopped working', body: "CRM no longer accepts this app's sign-in. Changes made in CRM do not show here until it works again, and those made here are kept and sent then." }])
    expect(crm.writes()).toEqual([])
    crm.behaviour.tokenRevoked = false
    await app.poll()
    expect(crm.records.contacts.get(theirs.id)).toMatchObject({ phone: '2', score: 4 })
    expect(await app.issues()).toEqual([])
  })

  it('waits as long as a source that limits its requests asks for, and counts that as no try', async () => {
    const { app, crm, theirs, id } = await openWithContact({ limitedFor: 1000 }, { readFirst: false })
    crm.behaviour.limitAfter = 0
    await app.save(id, { phone: '2' })
    await expect.poll(() => crm.writes().length, { timeout: 10_000 }).toBe(1)
    delete crm.behaviour.limitAfter
    await expect.poll(() => crm.records.contacts.get(theirs.id)!.phone, { timeout: 15_000 }).toBe('2')
    await app.settled()
    expect((await app.log()).map((one) => [one.event, one.attempt])).toEqual([['sent', 1], ['held', 0], ['sent', 1], ['accepted', 1]])
  })

  it('does not let one change it always fails on hold back the others, and gives that one to its author', async () => {
    const app = await open({ failsWrites: (body) => body.phone === 'crash' })
    const { crm } = app
    const [bad, good] = [crm.create('contacts', { phone: '1' }), crm.create('contacts', { phone: '1' })]
    await app.poll()
    await app.save((await app.contact(bad.id)).id, { phone: 'crash' })
    await app.settled()
    await app.save((await app.contact(good.id)).id, { phone: 'fine' })
    await app.poll()
    expect(crm.records.contacts.get(good.id)!.phone).toBe('fine')
    for (let n = 0; n < 4; n++) await app.poll()
    expect((await app.issues()).map((one) => [one.kind, one.new_value])).toEqual([['failing', 'crash']])
    const tried = crm.writes().length
    await app.poll()
    expect(crm.writes()).toHaveLength(tried)
  })
})

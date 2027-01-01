import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { messageOf, walPosition, walSince } from '../../test-support/wal-records'
import { sqlOf } from './synced-app'
import { withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('sending changes to an outside system', () => {
  const { open, openWithContact } = withApp()

  it('keeps a change that waits when a poll brings another field of the record, takes that field, and still sends ours', async () => {
    const { app, crm, theirs, id } = await openWithContact({ failsWrites: true })
    await app.save(id, { phone: '2' })
    await app.settled()
    expect(await app.pending()).toMatchObject([{ field: 'phone', old_value: '1', new_value: '2', state: 'waiting' }])
    crm.behaviour.failsWrites = false
    crm.update('contacts', theirs.id, { email: 'new@crm.test' })
    // What the poll brought is here before the push it lets go arrives.
    const held = crm.hold((request) => request.startsWith('PATCH'))
    await app.startPoll()
    await held.arrived
    expect(await app.contact(theirs.id)).toMatchObject({ email: 'new@crm.test', phone: '2' })
    held.release()
    await app.settled()
    expect(crm.records.contacts.get(theirs.id)).toMatchObject({ email: 'new@crm.test', phone: '2' })
    await app.poll()
    expect(await app.pending()).toEqual([])
  })

  it('knows its own change when a poll brings it back: nothing is written or sent again, with one read of the changes for the page', async () => {
    const app = await open({}, { pageSize: 100 })
    const theirs = Array.from({ length: 30 }, (_, n) => app.crm.create('contacts', { phone: String(n) }))
    await app.poll()
    for (const { id } of await app.all<{ id: number }>(sqlOf('select id from contacts'))) await app.save(id, { phone: `new ${id}` })
    await app.settled()
    expect(app.crm.writes()).toHaveLength(30)
    const written = () => app.all<{ count: number }>(sqlOf('select count(*)::int as count from changes.history'))
    const before = await written()
    app.statements.length = 0
    await app.poll()
    expect(await written()).toEqual(before)
    expect(app.crm.writes()).toHaveLength(30)
    expect(app.statements.filter((one) => one.includes('for update of p'))).toHaveLength(1)
    expect(await app.pending()).toEqual([])
    expect((await app.contact(theirs[3]!.id)).phone).toMatch(/^new /)
  })

  it('never sends back what a poll brought, and names the sync in the replication message of its writes', async () => {
    const app = await open()
    await app.all(sqlOf('create extension if not exists pg_walinspect'))
    const start = await walPosition(app.db)
    app.crm.create('contacts', { phone: '1' })
    await app.poll()
    const [written] = await app.all<{ xid: string }>(sqlOf(`select ("transaction" % 4294967296)::text as xid from changes.history where "resource" = 'contacts'`))
    const messages = (await walSince(app.db, start)).flatMap((record) => messageOf(record) ?? []).filter((one) => one.xid === written!.xid && one.prefix === 'protobase_actor')
    expect(messages.at(-1)?.content).toMatchObject({ id: 'sync:crm', via: 'sync:crm' })
    expect(await app.pending()).toEqual([])
    expect(app.crm.writes()).toEqual([])
  })

  it('sends the last of two edits made while the first was on its way, and nothing for a value typed back before it left', async () => {
    const { app, crm, theirs, id } = await openWithContact()
    const held = crm.hold((request) => request.startsWith('PATCH'))
    await app.save(id, { phone: '2' })
    await held.arrived
    await app.save(id, { phone: '3' })
    held.release()
    await app.settled()
    await app.poll()
    expect(crm.records.contacts.get(theirs.id)!.phone).toBe('3')
    expect(await app.pending()).toEqual([])
    crm.behaviour.failsWrites = true
    await app.save(id, { phone: '4' })
    await app.settled()
    await app.save(id, { phone: '3' })
    expect(await app.pending()).toEqual([])
  })

  it('sends a value typed back while the one before it was on its way', async () => {
    const { app, crm, theirs, id } = await openWithContact()
    const held = crm.hold((request) => request.startsWith('PATCH'))
    await app.save(id, { phone: '2' })
    await held.arrived
    await app.save(id, { phone: '1' })
    held.release()
    await app.settled()
    await app.poll()
    expect(crm.records.contacts.get(theirs.id)!.phone).toBe('1')
    expect((await app.contact(theirs.id)).phone).toBe('1')
    expect(await app.pending()).toEqual([])
  })

  it('does not let an answer read before a push was confirmed undo the change, or call the next one a conflict', async () => {
    const { app, crm, theirs, id } = await openWithContact()
    crm.update('contacts', theirs.id, { email: 'new@crm.test' })
    const held = crm.hold((request) => request.startsWith('GET /contacts?since'))
    await app.startPoll()
    await held.arrived
    await app.save(id, { phone: '2' })
    await expect.poll(async () => (await app.pending())[0]?.state, { timeout: 10_000 }).toBe('confirmed')
    crm.behaviour.failsWrites = true
    await app.save(id, { phone: '3' })
    await expect.poll(() => crm.writes().length, { timeout: 10_000 }).toBe(2)
    held.release()
    await app.settled()
    expect(await app.contact(theirs.id)).toMatchObject({ phone: '3', email: 'new@crm.test' })
    expect(await app.pending()).toMatchObject([{ state: 'waiting', new_value: '3' }])
    crm.behaviour.failsWrites = false
    await app.poll()
    await app.poll()
    expect(crm.records.contacts.get(theirs.id)!.phone).toBe('3')
    expect(await app.pending()).toEqual([])
  })

  it('takes a value the source tidied', async () => {
    const { app, crm, theirs, id } = await openWithContact({ tidiesPhones: true })
    await app.save(id, { phone: '06 12-34' })
    await app.settled()
    await app.poll()
    expect((await app.contact(theirs.id)).phone).toBe('061234')
    expect(await app.pending()).toEqual([])
    expect(crm.writes()).toHaveLength(1)
  })

  it('sends again what the source answered with a conflict of its own, after a second', async () => {
    const { app, crm, theirs, id } = await openWithContact({ overtakes: true })
    await app.save(id, { phone: '2' })
    await expect.poll(() => crm.records.contacts.get(theirs.id)!.phone, { timeout: 15_000 }).toBe('2')
    await app.settled()
    expect((await app.log()).map((one) => one.event)).toEqual(['sent', 'held', 'sent', 'accepted'])
  })

  it('gives a change that a source always fails to read first to its author, rather than wait for good', async () => {
    const { app, id } = await openWithContact({ refusesIds: true })
    await app.save(id, { phone: '2' })
    for (let n = 0; n < 5; n++) await app.poll()
    expect(app.crm.writes()).toEqual([])
    expect(await app.issues()).toMatchObject([{ kind: 'failing', field: 'phone', reason: expect.stringContaining('unknown query') }])
  })

  it('drops the changes of a field the app sends no more', async () => {
    const { app, id } = await openWithContact({ failsWrites: true })
    await app.save(id, { phone: '2' })
    await app.settled()
    await app.restart({ push: false })
    await app.poll()
    expect(await app.pending()).toEqual([])
    expect((await app.log()).at(-1)).toMatchObject({ event: 'withdrawn', field: 'phone', reason: 'The app no longer sends this field' })
  })

  it('looks no further for a change of a field the app sends no more, before a poll drops it', async () => {
    const { app, crm, id } = await openWithContact()
    await app.all(sqlOf(`insert into sync.pending (resource, key, field, old_value, new_value) values ('contacts', '${id}', 'fax', '"1"', '"2"')`))
    await app.save(id, { phone: '2' })
    await app.settled()
    expect(crm.writes().map((one) => one.body)).toEqual([{ phone: '2' }])
  })
})

import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { sqlOf } from './synced-app'
import { withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('making a record of ours in an outside system', () => {
  const { open, openWithContact } = withApp()

  const ours = { email: 'ours@app.test', phone: '5', score: 3 }

  it('makes it there with its values, without a field that is only ours, and gives it its id here', async () => {
    const app = await open()
    await app.poll()
    const id = await app.add({ ...ours, note: 'ours alone' })
    await app.settled()
    const { body } = app.crm.writes()[0]!
    expect(body).toEqual({ id: expect.stringMatching(/^[\da-f-]{36}$/), ...ours })
    await app.poll()
    expect(await app.all(sqlOf('select id, external_id, note from contacts'))).toEqual([{ id, external_id: body.id, note: 'ours alone' }])
    expect(app.crm.writes()).toHaveLength(1)
    expect(await app.pending()).toEqual([])
  })

  it('makes it once although the first answer is lost', async () => {
    const app = await open({ takesThenFails: true })
    await app.poll()
    const id = await app.add(ours)
    await app.settled()
    expect(app.crm.records.contacts.size).toBe(1)
    app.crm.behaviour.takesThenFails = false
    await app.poll()
    await app.poll()
    expect(app.crm.records.contacts.size).toBe(1)
    expect(await app.all(sqlOf('select id, email from contacts'))).toEqual([{ id, email: ours.email }])
    expect(await app.pending()).toEqual([])
  })

  it('makes it once when it is changed while it is on its way, and is one record here when a poll brings it meanwhile', async () => {
    const app = await open({ givesIds: true })
    await app.poll()
    const held = app.crm.hold((request) => request.startsWith('POST'))
    const id = await app.add(ours)
    await held.arrived
    await app.save(id, { email: 'later@app.test' })
    await app.startPoll()
    await expect.poll(async () => (await app.all(sqlOf('select id from contacts'))).length, { timeout: 10_000 }).toBe(2)
    held.release()
    await app.settled()
    await app.poll()
    expect(app.crm.writes().map(({ method }) => method)).toEqual(['POST', 'PATCH'])
    expect(await app.all(sqlOf('select id, email, external_id from contacts'))).toEqual([{ id, email: 'later@app.test', external_id: [...app.crm.records.contacts.keys()][0] }])
    expect(await app.pending()).toEqual([])
  })

  it('leaves both records alone when the source answers with one that was here already', async () => {
    const { app, theirs, id } = await openWithContact({ mergesByEmail: true })
    await app.save(id, { note: 'a note' })
    const mine = await app.add({ email: 'one@crm.test', score: 9 })
    await app.settled()
    expect(await app.all(sqlOf('select id, external_id, note from contacts order by id'))).toEqual([{ id, external_id: theirs.id, note: 'a note' }, { id: mine, external_id: null, note: null }])
    expect(await app.issues()).toMatchObject([{ kind: 'invalid', field: 'email', record_key: String(mine), reason: 'It has this record already, and that one is here too' }, { field: 'score' }])
    expect(await app.recordSync(mine)).toMatchObject({ in_source: false })
    await expect(app.settle(mine, { email: 'theirs' })).rejects.toThrow('not-in-source')
  })

  it('makes it once when two jobs send at the same time', async () => {
    const { app, crm, id } = await openWithContact()
    const [{ id: company }] = await app.all(sqlOf(`insert into companies (name) values ('Only here') returning id`)) as [{ id: number }]
    const held = crm.hold((request) => request.startsWith('PATCH'))
    // One job finds both records to send, and is held at the first.
    await app.all(sqlOf(`update contacts set phone = '2' where id = ${id}; insert into contacts (email, company_id) values ('ours@app.test', ${company}); update sync.pending set changed_at = changed_at - interval '1 minute' where "key" = '${id}'`))
    await held.arrived
    // Another makes the second one meanwhile, all but its company.
    await app.all(sqlOf(`update contacts set score = 2 where email = 'ours@app.test'`))
    const given = async () => (await app.all(sqlOf(`select external_id from contacts where email = 'ours@app.test'`)))[0]!.external_id
    await expect.poll(given, { timeout: 10_000 }).not.toBeNull()
    const sending = async () => (await app.all(sqlOf(`select 1 from jobs.job where name = 'sync.push' and state = 'active'`))).length
    await expect.poll(sending, { timeout: 10_000 }).toBe(1)
    const first = await given()
    await app.all(sqlOf(`update companies set external_id = 'late' where id = ${company}; update sync.pending set next_at = now() where "field" = 'company_id'`))
    held.release()
    await app.settled()
    expect(crm.writes().filter(({ method }) => method === 'POST')).toHaveLength(1)
    expect(await given()).toBe(first)
    expect(crm.records.contacts.get(first)).toMatchObject({ email: 'ours@app.test', company: { id: 'late' } })
  })

  it('leaves a record alone that came in after ours was refused, also when the source then answers with that one', async () => {
    const app = await open({ mergesByEmail: true, refuses: (body) => (body.email === 'none' ? { why: 'No such address' } : undefined) })
    await app.poll()
    const mine = await app.add({ email: 'none', score: 3 })
    await app.settled()
    const theirs = app.crm.create('contacts', { email: 'two@crm.test' })
    await app.poll()
    const { id } = await app.contact(theirs.id)
    await app.save(id, { note: 'a note' })
    await app.save(mine, { email: 'two@crm.test' })
    await app.settled()
    expect(await app.all(sqlOf('select id, external_id, note from contacts order by id'))).toEqual([{ id: mine, external_id: null, note: null }, { id, external_id: theirs.id, note: 'a note' }])
    expect(await app.issues()).toContainEqual(expect.objectContaining({ field: 'email', reason: 'It has this record already, and that one is here too' }))
  })

  it('drops what waits of it once the app makes no records there any more', async () => {
    const app = await open({ failsWrites: true })
    await app.poll()
    await app.add(ours)
    await app.settled()
    expect(await app.pending()).toMatchObject([{ state: 'waiting' }, { state: 'waiting' }, { state: 'waiting' }])
    await app.restart({ creates: false })
    await app.poll()
    expect(await app.pending()).toEqual([])
    expect((await app.log()).at(-1)).toMatchObject({ event: 'withdrawn', reason: 'The app no longer makes records there' })
  })

  it('forgets the id it was to be made with when it is deleted here', async () => {
    const app = await open({ refuses: () => ({ why: 'No' }) })
    await app.poll()
    const mine = await app.add(ours)
    await app.settled()
    expect(await app.all(sqlOf('select "key" from sync.creations'))).toEqual([{ key: String(mine) }])
    await app.remove(mine)
    expect(await app.all(sqlOf('select "key" from sync.creations'))).toEqual([])
  })

  it('makes a record from before anything was sent whole, with the first change of it', async () => {
    const app = await open()
    await app.poll()
    await app.all(sqlOf(`alter table contacts disable trigger contacts_sync_insert; insert into contacts (email, phone, score) values ('old@app.test', '7', 4); alter table contacts enable trigger contacts_sync_insert`))
    const [{ id }] = await app.all(sqlOf('select id from contacts')) as [{ id: number }]
    await app.save(id, { phone: '8' })
    await app.settled()
    expect([...app.crm.records.contacts.values()]).toMatchObject([{ email: 'old@app.test', phone: '8', score: 4 }])
  })

  it('sends the relation of a record from before anything was sent once the source has what it points to, and keeps it until then', async () => {
    const app = await open()
    await app.poll()
    const [{ id: company }] = await app.all(sqlOf(`insert into companies (name) values ('Only here') returning id`)) as [{ id: number }]
    await app.all(sqlOf(`alter table contacts disable trigger contacts_sync_insert; insert into contacts (email, company_id) values ('old@app.test', ${company}); alter table contacts enable trigger contacts_sync_insert`))
    const [{ id }] = await app.all(sqlOf('select id from contacts')) as [{ id: number }]
    await app.save(id, { phone: '8' })
    await expect.poll(() => [...app.crm.records.contacts.values()], { timeout: 10_000 }).toMatchObject([{ email: 'old@app.test', phone: '8', company: null }])
    await app.poll()
    expect(await app.all(sqlOf('select company_id from contacts'))).toEqual([{ company_id: company }])
    await app.all(sqlOf(`update companies set external_id = 'late' where id = ${company}; update sync.pending set next_at = now()`))
    await app.poll()
    expect([...app.crm.records.contacts.values()]).toMatchObject([{ company: { id: 'late' } }])
    expect(app.crm.writes().map(({ method }) => method)).toEqual(['POST', 'PATCH'])
  })

  it('leaves a relation to a person when the source has not got what it points to after five tries', async () => {
    const { app, id } = await openWithContact()
    const [{ id: company }] = await app.all(sqlOf(`insert into companies (name) values ('Only here') returning id`)) as [{ id: number }]
    await app.save(id, { company_id: company })
    await expect.poll(async () => (await app.pending())[0]?.error, { timeout: 10_000 }).toBe('The record it points to is not there yet')
    await app.all(sqlOf('update sync.pending set attempts = 4, next_at = now()'))
    await app.poll()
    expect(await app.issues()).toMatchObject([{ kind: 'invalid', field: 'company_id', reason: 'The record it points to is not there yet' }])
  })

  it('sends a relation as the id the source has for it, and waits for one it has not got yet', async () => {
    const { app, crm, theirs, id } = await openWithContact()
    const there = crm.create('companies', { name: 'There' })
    await app.poll()
    const [{ id: company }] = await app.all(sqlOf('select id from companies')) as [{ id: number }]
    await app.save(id, { company_id: company })
    await app.settled()
    expect(crm.writes().at(-1)!.body).toEqual({ company: { id: there.id } })
    await app.poll()
    expect(await app.pending()).toEqual([])
    const [{ id: new_one }] = await app.all(sqlOf(`insert into companies (name) values ('Only here') returning id`)) as [{ id: number }]
    await app.save(id, { company_id: new_one, phone: '9' })
    await expect.poll(() => crm.records.contacts.get(theirs.id)!.phone, { timeout: 10_000 }).toBe('9')
    expect((await app.pending()).find((one) => one.field === 'company_id')).toMatchObject({ state: 'waiting', error: 'The record it points to is not there yet' })
    await app.all(sqlOf(`update companies set external_id = 'late' where id = ${new_one}`))
    await expect.poll(() => crm.records.contacts.get(theirs.id)!.company?.id, { timeout: 15_000 }).toBe('late')
    await app.settled()
  })
})

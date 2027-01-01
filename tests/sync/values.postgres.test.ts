import { describe, expect, it } from 'vitest'
import { writeEach } from '../../packages/server/src/sync/write-rows'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { sqlOf } from './synced-app'
import { withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('the values of an outside system', () => {
  const { open, openWithContact } = withApp()
  const code = '0b5a4f0e-6f2a-4a3c-9d4e-1f2a3b4c5d6e'

  it('finds a related record by a uuid however it is written, and sets only the row aside whose value is none', async () => {
    const app = await open({}, { push: false, map: { score: 'score', company_id: { from: 'company.id', matchBy: 'code' } } })
    const [company] = await app.all(sqlOf(`insert into companies (name, code) values ('Ours', '${code}') returning id`))
    const written = [code, code.toUpperCase(), `{${code}}`, code.replaceAll('-', '')]
    const good = written.map((id) => app.crm.create('contacts', { company: { id, name: '' } }))
    const bad = app.crm.create('contacts', { company: { id: 'nonsense', name: '' } })
    await app.poll()
    for (const { id } of good) expect(await app.contact(id)).toMatchObject({ company_id: company.id })
    expect(await app.contact(bad.id)).toBeUndefined()
    expect(await app.problems()).toMatchObject([{ remote_key: bad.id, problem: expect.stringContaining('invalid input syntax for type uuid') }])
  })

  it('finds a related record by a number the database computes', async () => {
    const app = await open({}, { push: false, map: { company_id: { from: 'company.id', matchBy: 'number' } } })
    const [company] = await app.all(sqlOf(`insert into companies (name) values ('Ours') returning id, number`))
    const theirs = app.crm.create('contacts', { company: { id: String(company.number), name: '' } })
    await app.poll()
    expect(await app.contact(theirs.id)).toMatchObject({ company_id: company.id })
  })

  it('counts the last of a record a page lists twice, whether it fits or not', async () => {
    const app = await open()
    const { contacts } = app.crm.records
    const later = (time: string, ms: number) => new Date(Date.parse(time) + ms).toISOString()
    const twice = (first: object, last: object) => {
      const one = app.crm.create('contacts', { company: { id: 'later', name: '' } })
      contacts.set(one.id, { ...one, ...first })
      // After the other in both lists: what changed is oldest first, and everything newest first.
      contacts.set(`${one.id} again`, { ...one, ...last, modified: later(one.modified, 1), created: later(one.created, -1) })
      return one.id
    }
    const [right, wrong] = [twice({ score: 'many' }, { score: 5 }), twice({ score: 5 }, { score: 'many' })]
    await app.poll()
    expect(await app.contact(right)).toMatchObject({ score: 5 })
    expect(await app.contact(wrong)).toBeUndefined()
    expect(await app.problems()).toEqual([{ resource: 'contacts', remote_key: wrong, problem: 'score “many” is not a number' }])
    expect(await app.all(sqlOf('select remote_key, value from sync.unmatched'))).toEqual([{ remote_key: right, value: 'later' }])
  })

  it('fills a relation with the key the source gives, and sets a row aside whose value is no key', async () => {
    const app = await open({}, { map: { company_id: 'company.id' } })
    const [company] = await app.all(sqlOf(`insert into companies (name) values ('Ours') returning id`))
    const [good, bad] = [String(company.id), 'nonsense'].map((id) => app.crm.create('contacts', { company: { id, name: '' } }))
    await app.poll()
    expect(await app.contact(good!.id)).toMatchObject({ company_id: company.id })
    expect(await app.problems()).toMatchObject([{ remote_key: bad!.id, problem: 'company_id “nonsense” is not a number' }])
  })

  it('sets a row aside whose value its column cannot hold, also while a change made here waits', async () => {
    const { app, crm, theirs, id } = await openWithContact()
    const other = crm.create('contacts', { phone: '2' })
    await app.poll()
    await app.save(id, { phone: '9' })
    crm.update('contacts', theirs.id, { score: 5_000_000_000 })
    crm.update('contacts', other.id, { phone: '3' })
    await app.poll()
    expect(await app.problems()).toMatchObject([{ remote_key: theirs.id, problem: expect.stringContaining('out of range for type integer') }])
    expect(await app.contact(other.id)).toMatchObject({ phone: '3' })
  })

  it('sets a row without an id aside, and a delete without one, which deletes nothing', async () => {
    // By a cursor, as a list that goes on from its last row has nowhere to go from one without an id.
    const app = await open({}, { bySearch: 'by cursor' })
    const [kept] = [app.crm.create('contacts', {}), app.crm.create('contacts', { id: '' })]
    const why = [{ resource: 'contacts', remote_key: '', problem: 'has no id at "id"' }]
    await app.poll()
    expect(await app.problems()).toEqual(why)
    expect((await app.differences()).count).toBe(1)
    await app.all(sqlOf('delete from sync.problems'))
    app.crm.behaviour.namelessDeletes = true
    app.crm.remove('contacts', '')
    app.crm.remove('contacts', kept!.id)
    await app.poll()
    expect(await app.problems()).toEqual(why)
    expect(await app.all(sqlOf('select * from sync.tombstones'))).toEqual([])
    expect(await app.contact(kept!.id)).toBeDefined()
  })

  it('looks up what waited for a related record as a changed map says, not as the old one did', async () => {
    const app = await open({ hiddenDeletes: true }, { push: false, overlap: '1 second' })
    const gone = app.crm.create('contacts', { company: { id: 'not a uuid', name: '' } })
    await app.poll()
    const waiting = () => app.all(sqlOf('select remote_key, value from sync.unmatched'))
    expect(await waiting()).toEqual([{ remote_key: gone.id, value: 'not a uuid' }])
    // No list has it any more, so no read replaces what was kept of it.
    app.crm.remove('contacts', gone.id)
    await app.restart({ map: { company_id: { from: 'company.id', matchBy: 'code' } } })
    await app.poll()
    expect(await waiting()).toEqual([])
  })

  it('leaves no savepoint behind for a row the database refuses', async () => {
    const { db } = await open()
    await db.transaction().execute(async (trx) => {
      const refused = await writeEach(trx, [{ key: 'a' }, { key: 'b' }], async () => void (await sqlOf(`select 'x'::integer`).execute(trx)))
      expect(refused.map((one) => one.remote_key)).toEqual(['a', 'b'])
      await expect(sqlOf('release savepoint sync_write').execute(trx)).rejects.toThrow('savepoint "sync_write" does not exist')
    })
  })

  it('only keeps which records there are when the map fills nothing', async () => {
    const app = await open({}, { map: {} })
    for (let n = 0; n < 3; n++) app.crm.create('contacts', { first: '', last: '' })
    await app.poll()
    await app.poll()
    expect((await app.differences()).count).toBe(3)
  })
})

import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { equal, sqlOf } from './synced-app'
import { wait, withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('pulling from an outside system', () => {
  const { open } = withApp()

  it('takes every record, with its company although that comes later, then edits, new records and deletes', async () => {
    const app = await open()
    const { crm } = app
    const companies = Array.from({ length: 5 }, (_, n) => crm.create('companies', { name: `Company ${n}` }))
    const contacts = Array.from({ length: 35 }, (_, n) => crm.create('contacts', { first: `First ${n}`, email: `${n}@x.test`, company: companies[n % 5]! }))
    await app.poll()
    await app.poll()
    expect(await app.differences()).toEqual(equal(35))
    crm.update('contacts', contacts[0]!.id, { score: 7 })
    crm.remove('contacts', contacts[1]!.id)
    crm.create('contacts', { first: 'New' })
    await app.poll()
    expect(await app.differences()).toEqual(equal(35))
  })

  it('writes nothing for rows that are as they were', async () => {
    const app = await open()
    app.crm.create('contacts', {})
    await app.poll()
    const versions = () => app.all(sqlOf('select id, xmin::text from contacts'))
    const before = await versions()
    await app.poll()
    expect(await versions()).toEqual(before)
  })

  it('keeps each change in the history as the source\'s, by its label and with what brought it', async () => {
    const app = await open()
    const theirs = app.crm.create('contacts', { score: 1 })
    await app.poll()
    app.crm.update('contacts', theirs.id, { score: 2 })
    await app.poll()
    const { id } = await app.contact(theirs.id)
    const { items } = await app.ask('GET', `contacts/${id}:history`)
    expect(items).toMatchObject([
      { operation: 'update', changed: ['score'], before: { score: 1 }, after: { score: 2 }, actor: { id: 'sync:crm', name: 'CRM' }, via: 'sync:crm' },
      { operation: 'create', actor: { id: 'sync:crm', name: 'CRM' }, via: 'sync:crm' },
    ])
  })

  it('leaves fields the map does not name alone, through a poll, a recheck and a changed map', async () => {
    const app = await open({}, { pageSize: 5, recheck: '1 second' })
    const { crm } = app
    const [known, changed, removed] = [crm.create('contacts', { id: 'known' }), ...Array.from({ length: 11 }, () => crm.create('contacts', {}))]
    await app.all(sqlOf(`insert into contacts (external_id, name, score, note, local_status) values ('known', 'Old name', 0, 'from before', 'parked')`))
    const internal = async (id: string) => {
      const { note, local_status } = await app.contact(id)
      return { note, local_status }
    }
    await app.poll()
    expect(await app.differences()).toEqual(equal(12))
    expect(await internal(changed!.id)).toEqual({ note: null, local_status: 'open' })
    await app.ask('PATCH', `contacts/${(await app.contact(changed!.id)).id}`, { note: 'call back', local_status: 'waiting' })
    const kept = async () => expect([await internal(known!.id), await internal(changed!.id)]).toEqual([{ note: 'from before', local_status: 'parked' }, { note: 'call back', local_status: 'waiting' }])

    crm.update('contacts', changed!.id, { score: 8, email: 'new@x.test' })
    await app.poll()
    expect(await app.contact(changed!.id)).toMatchObject({ score: 8, email: 'new@x.test' })
    await kept()
    crm.remove('contacts', removed!.id)
    await wait(1100)
    await app.poll()
    expect(await app.differences()).toEqual(equal(11))
    await kept()
    await app.restart({ map: { name: { from: (row) => row.first }, email: 'email', phone: 'phone', score: 'score' } })
    await app.poll()
    expect((await app.contact(changed!.id)).name).toBe('F')
    await kept()
  })
})

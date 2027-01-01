import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { equal, sqlOf } from './synced-app'
import { wait, withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('records the source does not list', () => {
  const { open } = withApp()

  it('keeps one that was here before the sync when everything is read first, and deletes it when that is read again', async () => {
    const app = await open({}, { recheck: '1 second' })
    for (let n = 0; n < 10; n++) app.crm.create('contacts', {})
    await app.all(sqlOf(`insert into contacts (external_id, name, note) values ('not-theirs', 'Ours', 'from before')`))
    await app.poll()
    expect(await app.contact('not-theirs')).toMatchObject({ note: 'from before' })
    await wait(1100)
    await app.poll()
    expect(await app.differences()).toEqual(equal(10))
  })

  it('deletes one of few when everything is read again', async () => {
    const app = await open({ hiddenDeletes: true }, { recheck: '1 second' })
    const theirs = Array.from({ length: 3 }, () => app.crm.create('contacts', {}))
    await app.poll()
    app.crm.remove('contacts', theirs[1]!.id)
    await wait(1100)
    await app.poll()
    expect(await app.differences()).toEqual(equal(2))
  })

  it('asks nothing more, and deletes nothing, for a job that waited while the last page was read', async () => {
    const app = await open({}, { recheck: '1 second' })
    for (let n = 0; n < 3; n++) app.crm.create('contacts', {})
    await app.poll()
    await wait(1100)
    await app.poll()
    const asked = app.crm.requests.length
    app.crm.behaviour.listsNothing = true
    await app.readEverything()
    expect(app.crm.requests).toHaveLength(asked)
    expect((await app.differences()).count).toBe(3)
  })

  it('knows a record by its id as the column writes it', async () => {
    const app = await open({}, { recheck: '1 second', idAs: 'integer' })
    for (let n = 1; n <= 10; n++) app.crm.create('contacts', { id: String(n).padStart(2, '0') })
    app.crm.create('contacts', { id: 'not a number' })
    await app.poll()
    await app.all(sqlOf(`update contacts set note = 'ours' where external_id = 1`))
    await wait(1100)
    await app.poll()
    expect(await app.contact('1')).toMatchObject({ note: 'ours' })
    expect(await app.all(sqlOf('select count(*)::int as count from contacts'))).toEqual([{ count: 10 }])
    expect(await app.problems()).toMatchObject([{ remote_key: 'not a number', problem: expect.stringContaining('invalid input syntax for type integer') }])
  })

  it('brings back one a soft delete kept when the source lists it again', async () => {
    const app = await open({}, { softDelete: true })
    const theirs = app.crm.create('contacts', { phone: '1' })
    await app.poll()
    app.crm.remove('contacts', theirs.id)
    await app.poll()
    expect((await app.contact(theirs.id)).deleted_at).not.toBeNull()
    app.crm.create('contacts', theirs)
    await app.poll()
    expect(await app.contact(theirs.id)).toMatchObject({ deleted_at: null, phone: '1' })
  })

  it('finds what was deleted before the app asked for a list of deletes', async () => {
    const app = await open({}, { listsDeletes: false })
    const theirs = Array.from({ length: 4 }, () => app.crm.create('contacts', {}))
    await app.poll()
    app.crm.remove('contacts', theirs[0]!.id)
    await app.poll()
    expect((await app.differences()).count).toBe(4)
    await app.restart({ listsDeletes: true })
    await app.poll()
    expect(await app.failing()).toEqual([])
    expect(await app.differences()).toEqual(equal(3))
  })
})

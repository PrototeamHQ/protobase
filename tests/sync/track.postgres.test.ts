import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { sqlOf } from './synced-app'
import { withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('keeping a change made here for its source', () => {
  const { open } = withApp()

  const withContact = async () => {
    const app = await open({}, { push: true })
    const theirs = app.crm.create('contacts', { phone: '1', score: 1 })
    await app.poll()
    return { app, theirs, id: (await app.contact(theirs.id)).id as number }
  }

  it('keeps each changed field with the value before and after and who changed it, and nothing of what a poll wrote', async () => {
    const { app, theirs, id } = await withContact()
    expect(await app.pending()).toEqual([])
    await app.save(id, { phone: '2', score: 5 })
    await app.save(id, { phone: '3' })
    expect(await app.pending()).toEqual([
      { key: String(id), field: 'phone', old_value: '1', new_value: '3', state: 'waiting', actor: 'user-ada' },
      { key: String(id), field: 'score', old_value: 1, new_value: 5, state: 'waiting', actor: 'user-ada' },
    ])
    app.crm.update('contacts', theirs.id, { email: 'new@crm.test' })
    await app.poll()
    expect((await app.pending()).map((one) => one.field)).toEqual(['phone', 'score'])
  })

  it('keeps nothing of a field that is only ours', async () => {
    const { app, id } = await withContact()
    await app.save(id, { note: 'call back', local_status: 'closed' })
    expect(await app.pending()).toEqual([])
  })

  it('forgets a change that is typed back before it left, and says so in the log', async () => {
    const { app, id } = await withContact()
    await app.save(id, { phone: '2' })
    await app.save(id, { phone: '1' })
    expect(await app.pending()).toEqual([])
    expect(await app.all(sqlOf('select event, field, old_value, new_value, actor, reason from sync.log'))).toEqual([{ event: 'withdrawn', field: 'phone', old_value: '1', new_value: '1', actor: 'user-ada', reason: null }])
  })

  it('forgets the changes of a record deleted here', async () => {
    const { app, id } = await withContact()
    await app.save(id, { phone: '2' })
    expect((await app.remove(id)).status).toBe(204)
    expect(await app.pending()).toEqual([])
    expect(await app.all(sqlOf('select event, reason from sync.log'))).toEqual([{ event: 'withdrawn', reason: 'The record was deleted here' }])
  })
})

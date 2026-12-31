import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import type { Behaviour } from './mock-crm'
import { equal, sqlOf } from './synced-app'
import { withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('an outside system that stops working', () => {
  const { open } = withApp()

  const down: Array<[string, Behaviour, string, string]> = [
    ['takes the sign-in no more', { tokenRevoked: true }, '401', "CRM no longer accepts this app's sign-in."],
    ['gives no answer', { silent: true }, 'GET contacts: ', 'CRM does not answer.'],
  ]
  it.each(down)('is told, listed and logged once when it %s, however many polls that lasts, and goes on when it works again', async (_what, behaviour, reason, why) => {
    const app = await open({}, { notifications: true })
    app.crm.create('contacts', {})
    await app.poll()
    expect(await app.issues()).toEqual([])
    Object.assign(app.crm.behaviour, behaviour)
    await app.poll()
    await app.poll()
    const listed = await app.issues()
    expect(listed.map((one) => [one.kind, one.resource]).sort()).toEqual([['stopped', 'companies'], ['stopped', 'contacts']])
    expect(listed.find((one) => one.resource === 'contacts').reason).toContain(reason)
    expect(await app.notifications()).toEqual([{ user_id: 'user-admin', title: 'The connection with CRM stopped working', body: `${why} Changes made in CRM do not show here until it works again, and those made here are kept and sent then.` }])
    for (const name of Object.keys(behaviour)) app.crm.behaviour[name as 'silent'] = false
    app.crm.create('contacts', {})
    await app.poll()
    await app.poll()
    expect(await app.issues()).toEqual([])
    expect(await app.differences()).toEqual(equal(2))
    expect(await app.log()).toMatchObject([{ event: 'stopped', system: 'CRM', resource: 'contacts', reason: expect.stringContaining(reason) }, { event: 'recovered', system: 'CRM', reason: null }])
    expect(await app.notifications()).toHaveLength(1)
  })

  it('stops every resource at the first request it does not answer', async () => {
    const app = await open()
    await app.poll()
    app.crm.behaviour.silent = true
    const asked = app.crm.requests.length
    await app.poll()
    expect(app.crm.requests.length - asked).toBe(1)
    expect((await app.stopped()).map((one) => [one.resource, one.cause])).toEqual([['companies', 'silent'], ['contacts', 'silent']])
  })

  it('tells only who may list a resource that it stopped, and never what the source answered', async () => {
    const app = await open({ tokenRevoked: true })
    await app.poll()
    expect((await app.stopped()).map((one) => one.resource)).toEqual(['companies', 'contacts'])
    expect(await app.stopped('visitor')).toEqual([{ resource: 'contacts', source: 'crm', since: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/), cause: 'credentials' }])
  })

  it('lists a row that could not be taken, logged once however many polls meet it, until it fits', async () => {
    const app = await open()
    const bad = app.crm.create('contacts', { score: 5000 })
    await app.poll()
    const [listed] = await app.issues()
    expect(listed).toMatchObject({ kind: 'not_taken', resource: 'contacts', remote_key: bad.id, reason: expect.stringContaining('contacts_score_check') })
    await app.poll()
    expect(await app.issues()).toEqual([listed])
    expect(await app.log()).toMatchObject([{ event: 'not_taken', system: 'CRM', resource: 'contacts', remote_key: bad.id }])
    app.crm.update('contacts', bad.id, { score: 5 })
    await app.poll()
    expect(await app.issues()).toEqual([])
  })

  it('lists nothing of a resource that is no longer synced', async () => {
    const app = await open({ tokenRevoked: true })
    await app.poll()
    await app.restart({ companies: false })
    expect((await app.issues()).map((one) => one.resource)).toEqual(['contacts'])
    app.crm.behaviour.tokenRevoked = false
    await app.poll()
    expect((await app.log()).map((one) => one.event)).toEqual(['stopped', 'recovered'])
  })

  it('keeps the log as long as the history', async () => {
    const app = await open({ tokenRevoked: true }, { days: 30 })
    await app.poll()
    await app.all(sqlOf(`insert into sync.log (at, source, event) values (now() - interval '31 days', 'crm', 'recovered')`))
    await app.run('history.prune')
    expect((await app.log()).map((one) => one.event)).toEqual(['stopped'])
  })
})

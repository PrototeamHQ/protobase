import { describe, expect, it } from 'vitest'
import { noteStopped } from '../../packages/server/src/sync/stopped'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import type { Behaviour } from './mock-crm'
import { equal, sqlOf, type SyncedApp } from './synced-app'
import { wait, withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('an outside system that stops working', () => {
  const { open, failures } = withApp()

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

  // Runs it held at the source, as another job has that, and changes the reads before it goes on.
  const noteWhile = async ({ db }: SyncedApp, change: string) => {
    const told: string[] = []
    const reading = { db, tell: async (_db: unknown, _source: unknown, { cause }: { cause: string }) => void told.push(cause) } as unknown as Parameters<typeof noteStopped>[0]
    const note = (await db.transaction().execute(async (trx) => {
      await sqlOf(`select 1 from sync.sources for update`).execute(trx)
      const noted = noteStopped(reading, { name: 'crm' } as Parameters<typeof noteStopped>[1], [{ name: 'contacts', pushed: [] }] as unknown as Parameters<typeof noteStopped>[2])
      await expect.poll(async () => (await sqlOf(`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`).execute(db)).rows.length, { timeout: 5000 }).toBe(1)
      await sqlOf(change).execute(db)
      return { noted }
    }))
    await note.noted
    return told
  }
  const failing = `update sync.reads set failed_at = now(), error = '500', cause = 'error' where resource = 'contacts' and read = 'changed'`
  const working = `update sync.reads set failed_at = null, error = null, cause = null where resource = 'contacts' and read = 'changed'`

  it('does not count as working when another job fails as one finds it works', async () => {
    const app = await open()
    await app.poll()
    await app.all(sqlOf(`update sync.sources set stopped_at = now()`))
    expect(await noteWhile(app, failing)).toEqual([])
    expect(await app.all(sqlOf('select stopped_at is not null as stopped from sync.sources'))).toEqual([{ stopped: true }])
    expect(await app.log()).toEqual([])
  })

  it('tells nobody of a stop another job found over meanwhile', async () => {
    const app = await open()
    await app.poll()
    await app.all(sqlOf(failing))
    expect(await noteWhile(app, working)).toEqual([])
    expect(await app.log()).toEqual([])
  })

  it('counts as stopped, and goes on when it asked to wait, though whom to tell cannot be had', async () => {
    const app = await open({}, { notifications: true, tell: () => { throw new Error('the team cannot be found') } })
    app.crm.create('contacts', {})
    await app.poll()
    Object.assign(app.crm.behaviour, { failures: [500], failsAt: (request: string) => request.includes('/contacts?'), limitAfter: 1, limitedFor: 1000 })
    const events = async () => (await app.log()).map((one) => one.event)
    await app.startPoll()
    // Logged once the poll is done with both lists, so it was asked to wait by then.
    await expect.poll(events, { timeout: 10_000 }).toContain('stopped')
    app.crm.behaviour.limitAfter = undefined
    // No other poll comes today but the one the first left to go on with.
    await expect.poll(events, { timeout: 15_000 }).toEqual(['stopped', 'recovered'])
    await app.settled()
    expect(await failures()).toEqual(['the team cannot be found'])
  })

  it('works again once the list of deletes it stopped at is taken out', async () => {
    const app = await open()
    app.crm.create('contacts', {})
    await app.poll()
    Object.assign(app.crm.behaviour, { failures: [500, 500], failsAt: (request: string) => request.includes('only=deleted') })
    await app.poll()
    expect(await app.stopped()).toMatchObject([{ resource: 'companies' }, { resource: 'contacts' }])
    await app.restart({ listsDeletes: false })
    await app.poll()
    expect(await app.stopped()).toEqual([])
    expect((await app.log()).map((one) => one.event)).toEqual(['stopped', 'recovered'])
  })

  it('works again once the recheck it stopped at is taken out', async () => {
    const app = await open({}, { recheck: '1 second' })
    for (let n = 0; n < 3; n++) app.crm.create('contacts', {})
    await app.poll()
    app.crm.behaviour.listsNothing = true
    await wait(1100)
    await app.poll()
    expect(await app.stopped()).toMatchObject([{ resource: 'contacts', cause: 'fewer' }])
    await app.restart({ recheck: undefined })
    await app.poll()
    expect(await app.stopped()).toEqual([])
    expect((await app.differences()).count).toBe(3)
  })

  it('works again at the next page of a recheck it stopped, not at the end of it', async () => {
    const app = await open({}, { recheck: '1 second', pageSize: 5 })
    for (let n = 0; n < 12; n++) app.crm.create('contacts', {})
    await app.poll()
    const ofEverything = (request: string) => request.includes('/contacts?order=newest')
    Object.assign(app.crm.behaviour, { failures: [500], failsAt: ofEverything })
    await wait(1100)
    await app.poll()
    expect(await app.stopped()).toHaveLength(1)
    const held = app.crm.hold((request) => ofEverything(request) && request.includes('at_id'))
    await app.startPoll()
    await held.arrived
    expect(await app.stopped()).toEqual([])
    held.release()
    await app.settled()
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

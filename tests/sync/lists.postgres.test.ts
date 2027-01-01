import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import type { Behaviour } from './mock-crm'
import { equal, sqlOf, type AppOptions } from './synced-app'
import { wait, withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('reading the lists of an outside system', () => {
  const { open, failures } = withApp()

  const zoneless = (at: Date) => at.toISOString().slice(0, 19).replace('T', ' ')
  const ways: Array<[string, Behaviour, AppOptions?]> = [
    ['times in whole seconds', { coarseTimes: true }],
    ['times without a zone', { coarseTimes: true, zonelessTimes: true }, { timeAs: zoneless }],
    ['pages of fewer rows than asked', { cap: 3 }],
    ['a search by POST, with a cursor that ends the list', {}, { bySearch: 'by cursor' }],
    ['a search by POST, with an empty cursor at its end', { emptyCursor: true }, { bySearch: 'by cursor' }],
    ['a search by POST that goes on by time alone', {}, { bySearch: 'by time' }],
  ]
  it.each(ways)('ends equal with %s', async (_way, behaviour, options = {}) => {
    const app = await open(behaviour, { pageSize: 5, ...options })
    const { crm } = app
    const theirs = Array.from({ length: 23 }, (_, n) => crm.create('contacts', { phone: String(n) }))
    await app.poll()
    for (const one of theirs.slice(0, 12)) crm.update('contacts', one.id, { score: 8 })
    crm.remove('contacts', theirs[20]!.id)
    await app.poll()
    expect(await app.differences()).toEqual(equal(22))
  })

  it('stops, and says why, at a list that gives the same page twice', async () => {
    const app = await open({ ignoresPlace: true }, { pageSize: 5 })
    for (let n = 0; n < 12; n++) app.crm.create('contacts', {})
    await app.poll()
    const why = 'contacts gave the same page twice: its query does not go on from the page before'
    expect(await app.failing()).toEqual(['changed', 'everything'].map((read) => ({ resource: 'contacts', read, error: why, cause: 'other' })))
    expect(await app.issues()).toMatchObject([{ kind: 'stopped', resource: 'contacts', reason: why }])
  })

  it('finds a delete no list shows when everything is read again', async () => {
    const app = await open({ hiddenDeletes: true }, { recheck: '1 second' })
    const { crm } = app
    const theirs = Array.from({ length: 12 }, () => crm.create('contacts', {}))
    await app.poll()
    crm.remove('contacts', theirs[3]!.id)
    await wait(1100)
    await app.poll()
    expect(await app.differences()).toEqual(equal(11))
  })

  it.each([40, 10])('deletes nothing, and says so, when the source lists none of %i records all at once', async (count) => {
    const app = await open({}, { recheck: '1 second', pageSize: 100 })
    const { crm } = app
    for (let n = 0; n < count; n++) crm.create('contacts', {})
    await app.poll()
    crm.behaviour.listsNothing = true
    await wait(1100)
    await app.poll()
    expect((await app.differences()).count).toBe(count)
    const why = `The source no longer lists ${count} of ${count} records, so none was deleted`
    expect(await app.issues()).toMatchObject([{ kind: 'stopped', resource: 'contacts', reason: why }])
    expect(await app.stopped()).toMatchObject([{ resource: 'contacts', cause: 'fewer' }])
    crm.behaviour.listsNothing = false
    await wait(1100)
    await app.poll()
    expect(await app.stopped()).toEqual([])
  })

  it('says once that a recheck lacks too many records, since when, and again after it was well', async () => {
    const app = await open({ hiddenDeletes: true }, { recheck: '1 second', pageSize: 5 })
    const { crm } = app
    const theirs = Array.from({ length: 14 }, () => crm.create('contacts', {}))
    const recheck = async () => {
      await wait(1100)
      await app.poll()
      return [(await app.log()).map((one) => one.event), await app.all(sqlOf(`select failed_at from sync.reads where failed_at is not null`))] as const
    }
    await app.poll()
    // Seven stay, so a recheck has pages that are fine before the end that is not.
    for (const one of theirs.slice(7)) crm.remove('contacts', one.id)
    const [told, since] = await recheck()
    expect(told).toEqual(['stopped'])
    expect(await recheck()).toEqual([['stopped'], since])
    // An outage on the way neither takes its place nor clears it.
    Object.assign(crm.behaviour, { failures: [500], failsAt: (request: string) => request.includes('/contacts?order=newest') })
    expect(await recheck()).toEqual([['stopped'], since])
    expect(await recheck()).toEqual([['stopped'], since])
    for (const one of theirs.slice(7)) crm.create('contacts', one)
    expect(await recheck()).toEqual([['stopped', 'recovered'], []])
    for (const one of theirs.slice(7)) crm.remove('contacts', one.id)
    expect((await recheck())[0]).toEqual(['stopped', 'recovered', 'stopped'])
  })

  it('lets a slow page of everything neither undo a newer change nor bring a deleted record back', async () => {
    const app = await open()
    const { crm } = app
    const [changed, removed, kept] = [crm.create('contacts', { score: 1 }), crm.create('contacts', {}), crm.create('contacts', {})]
    const held = crm.hold((request) => request.includes('/contacts?order=newest'))
    await app.startPoll()
    await held.arrived
    crm.update('contacts', changed!.id, { score: 9 })
    crm.remove('contacts', removed!.id)
    await app.startPoll()
    await expect.poll(async () => (await app.contact(changed!.id))?.score, { timeout: 10_000 }).toBe(9)
    await expect.poll(async () => (await app.all(sqlOf('select 1 from sync.tombstones'))).length, { timeout: 10_000 }).toBe(1)
    held.release()
    await app.settled()
    expect(await app.differences()).toEqual(equal(2))
    expect(await app.contact(kept!.id)).toBeDefined()
  })

  it('notes nothing of a record that is here when a page of everything has an older version that does not fit', async () => {
    const app = await open({}, { overlap: '1 second' })
    const { crm } = app
    const theirs = crm.create('contacts', { score: 5 })
    // Older than the poll's overlap, which starts at a whole second, so only the page of everything has it.
    await wait(2100)
    await app.poll()
    Object.assign(crm.records.contacts.get(theirs.id)!, { score: 'many' })
    await app.all(sqlOf(`update sync.reads set done_at = null where "read" = 'everything'`))
    await app.poll()
    expect(await app.contact(theirs.id)).toMatchObject({ score: 5 })
    expect(await app.problems()).toEqual([])
  })

  it.each([['the first read of everything', 'order=newest', undefined], ['a poll', 'since=', 'poll']] as const)('misses nothing when pages by number move during %s', async (_when, list, poll) => {
    const app = await open({ offsetPages: true }, { pageSize: 5, bySkip: true, recheck: '1 second', overlap: '1 second' })
    const { crm } = app
    const theirs = Array.from({ length: 23 }, (_, n) => crm.create('contacts', { phone: String(n) }))
    // Made before the poll's overlap, which starts at a whole second, so only the read of everything can bring them.
    await wait(2100)
    if (poll) {
      await app.poll()
      for (const one of theirs) crm.update('contacts', one.id, { score: 7 })
    }
    const held = crm.hold((request) => request.includes('/contacts?') && request.includes(list) && request.includes('skip=4'))
    await app.startPoll()
    await held.arrived
    // Rows the pages so far had are gone, so those after them move up past the place the next page starts at.
    for (const one of poll ? theirs.slice(0, 4) : theirs.slice(-4)) crm.remove('contacts', one.id)
    held.release()
    await app.settled()
    expect((await app.differences()).onlyTheirs).toEqual([])
    await wait(1100)
    await app.poll()
    expect(await app.differences()).toEqual(equal(19))
  })

  it('misses nothing when the cursor of a search counts rows and a record changes during a poll', async () => {
    const app = await open({ offsetPages: true }, { pageSize: 5, bySearch: 'by time', overlap: '1 second' })
    const { crm } = app
    const theirs = Array.from({ length: 23 }, (_, n) => crm.create('contacts', { phone: String(n) }))
    await app.poll()
    for (const one of theirs) crm.update('contacts', one.id, { score: 7 })
    // Older than the overlap of the poll after this one, which would bring what this one passes over.
    await wait(2100)
    const held = crm.hold((request) => request === 'POST /contacts/search')
    await app.startPoll()
    await held.arrived
    // These move to the end, so those after them move up past the place the second page would start at.
    for (const one of theirs.slice(0, 4)) crm.update('contacts', one.id, { score: 8 })
    held.release()
    await app.settled()
    await app.poll()
    expect(await app.differences()).toEqual(equal(23))
  })

  it('goes on at the page it had after the process was replaced', async () => {
    const app = await open({}, { pageSize: 5, timeout: '30 seconds' })
    const { crm } = app
    for (let n = 0; n < 23; n++) crm.create('contacts', { phone: String(n) })
    const held = crm.hold((request) => request.includes('/contacts?order=newest') && request.includes('at_id'))
    await app.startPoll()
    await held.arrived
    await app.restart()
    held.release()
    await app.poll()
    await app.poll()
    expect(await app.differences()).toEqual(equal(23))
    const firstPages = crm.requests.filter((one) => one.path.includes('/contacts?order=newest') && !one.path.includes('at_id'))
    expect(firstPages).toHaveLength(1)
    // The one job that was cut off.
    expect(await failures()).toEqual(['pg-boss shut down while active'])
  })

  it('writes every record again when its map changed', async () => {
    const app = await open()
    const { crm } = app
    for (let n = 0; n < 12; n++) crm.create('contacts', { first: `First ${n}` })
    await app.poll()
    await app.restart({ map: { name: { from: (row) => row.first }, email: 'email', phone: 'phone', score: 'score' } })
    await app.poll()
    expect((await app.contact([...crm.records.contacts.keys()][4]!)).name).toBe('First 4')
  })

  it('leaves out what the map does not name, and sets a row aside whose value does not fit', async () => {
    const app = await open()
    const { crm } = app
    const [good, bad] = [crm.create('contacts', { internal: 'secret' }), crm.create('contacts', { score: 5000 })]
    await app.poll()
    expect(JSON.stringify(await app.contact(good!.id))).not.toContain('secret')
    expect(await app.contact(bad!.id)).toBeUndefined()
    expect(await app.problems()).toMatchObject([{ resource: 'contacts', remote_key: bad!.id, problem: expect.stringContaining('contacts_score_check') }])
    crm.update('contacts', bad!.id, { score: 5 })
    await app.poll()
    expect(await app.problems()).toEqual([])
    expect(await app.contact(bad!.id)).toMatchObject({ score: 5 })
  })
})

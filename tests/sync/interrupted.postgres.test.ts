import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { equal, sqlOf } from './synced-app'
import { wait, withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('reading an outside system that interrupts', () => {
  const { open } = withApp()

  it.each(['drop', 'html', 500] as const)('goes on at the page it had after a request failed (%s)', async (failure) => {
    const app = await open({}, { pageSize: 5 })
    for (let n = 0; n < 22; n++) app.crm.create('contacts', { phone: String(n) })
    const pages = () => app.crm.requests.map(({ path }) => path).filter((path) => path.includes('/contacts?order=newest'))
    // The second page of everything, when the first is taken. Time after time, as the runtime itself asks again over each connection it kept when one is dropped.
    Object.assign(app.crm.behaviour, { failures: Array.from({ length: 20 }, () => failure), failsAt: (request: string) => request.includes('/contacts?order=newest') && request.includes('at_id') })
    await app.poll()
    expect((await app.stopped()).map((one) => one.resource)).toEqual(['contacts'])
    app.crm.behaviour.failures = []
    const [first, second, ...more] = pages()
    await app.poll()
    expect(pages()[2 + more.length]).toBe(second)
    expect(pages().filter((path) => path === first)).toHaveLength(1)
    await app.poll()
    expect(await app.differences()).toEqual(equal(22))
    expect(await app.stopped()).toEqual([])
  })

  it.each([false, true])('waits as long as it asks when it takes no more requests, or a growing time when it does not say (silent: %s)', async (silentLimit) => {
    const app = await open({ limitAfter: 4, limitedFor: 300, silentLimit }, { pageSize: 5 })
    const { crm } = app
    for (let n = 0; n < 22; n++) crm.create('contacts', { phone: String(n) })
    await app.poll()
    const [blocked] = await app.all(sqlOf(`select extract(epoch from "blocked_until" - now())::float8 as seconds from sync.sources`))
    expect(blocked.seconds).toBeGreaterThan(0)
    expect(blocked.seconds).toBeLessThanOrEqual(silentLimit ? 10 : 1)
    const asked = crm.requests.length
    await app.poll()
    expect(crm.requests).toHaveLength(asked)
    // A limit is no failure.
    expect(await app.failing()).toEqual([])
    crm.behaviour.limitAfter = undefined
    // Until the mock takes requests again.
    await wait(400)
    await app.all(sqlOf(`update sync.sources set blocked_until = null`))
    await app.all(sqlOf(`update jobs.job set start_after = now() where name = 'sync.everything' and state = 'created'`))
    await expect.poll(async () => {
      await app.poll()
      return (await app.differences()).onlyTheirs
    }, { timeout: 15_000 }).toEqual([])
  })
})

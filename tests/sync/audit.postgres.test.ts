import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import { withApp } from './with-app'

const story = (rows: any[]) => rows.map((one) => [one.event, one.field, one.actor])

describe.skipIf(!(await postgresTemplateReady('jobs')))('the sync log', () => {
  const { openWithContact } = withApp()

  it('has a change that was sent and accepted, once', async () => {
    const { app, id } = await openWithContact()
    await app.save(id, { phone: '2' })
    await app.settled()
    await app.poll()
    const log = await app.log()
    expect(story(log)).toEqual([['sent', 'phone', 'user-ada'], ['accepted', 'phone', 'user-ada']])
    expect(log[1]).toMatchObject({ system: 'CRM', resource: 'contacts', record_key: String(id), attempt: 1, old_value: '1', new_value: '2', actor_name: 'user-ada', change_url: expect.stringMatching(new RegExp(`^/contacts/${id}\\?change=\\d+$`)) })
  })

  it('has why the source refused one, and what became of the correction', async () => {
    const { app, id } = await openWithContact({ refuses: (body) => (body.score > 100 ? { field: 'score', why: 'Too high' } : undefined) })
    await app.save(id, { score: 500 })
    await app.settled()
    await app.save(id, { score: 50 })
    await app.settled()
    const log = await app.log()
    expect(story(log)).toEqual(['sent', 'refused', 'sent', 'accepted'].map((event) => [event, 'score', 'user-ada']))
    expect(log[1]).toMatchObject({ refusal: 'invalid', reason: 'Too high', new_value: 500 })
  })

  it('has a change held while the source is down, one made meanwhile, and both sent again', async () => {
    const { app, crm, id } = await openWithContact({ failsWrites: true })
    await app.save(id, { phone: '2' })
    await app.settled()
    await app.save(id, { email: 'two@crm.test' }, 'user-ben')
    await app.settled()
    crm.behaviour.failsWrites = false
    await app.poll()
    const log = await app.log()
    const phone = log.filter((one) => one.field === 'phone')
    expect(phone.map((one) => [one.event, one.attempt])).toEqual([['sent', 1], ['held', 1], ['sent', 2], ['accepted', 2]])
    expect(phone[1].reason).toContain('500')
    expect(story(log.filter((one) => one.field === 'email'))).toEqual(['held', 'sent', 'accepted'].map((event) => [event, 'email', 'user-ben']))
  })

  it.each([['ours', 'kept_ours'], ['theirs', 'kept_theirs']] as const)('has a conflict, and who settled it for %s', async (side, event) => {
    const { app, crm, theirs, id } = await openWithContact()
    crm.update('contacts', theirs.id, { score: 10 })
    await app.save(id, { score: 2 })
    await app.settled()
    await app.ignore(id, ['score'])
    await app.settle(id, { score: side }, 'user-ben')
    await app.settled()
    const log = await app.log()
    expect(story(log).slice(0, 3)).toEqual([['conflict', 'score', 'user-ada'], ['ignored', 'score', 'user-ada'], [event, 'score', 'user-ben']])
    expect(log[0]).toMatchObject({ old_value: 1, new_value: 2, source_value: 10 })
    expect(story(log).slice(3)).toEqual(side === 'ours' ? [['sent', 'score', 'user-ben'], ['accepted', 'score', 'user-ben']] : [])
  })

  it('has a conflict a setting settled, as the sync', async () => {
    const { app, crm, theirs, id } = await openWithContact({}, { conflict: 'theirs' })
    crm.update('contacts', theirs.id, { score: 10 })
    await app.save(id, { score: 2 })
    await app.settled()
    expect(await app.log()).toMatchObject([{ event: 'kept_theirs', field: 'score', actor: 'sync:crm', actor_name: 'CRM', new_value: 2, source_value: 10, reason: 'By the conflict setting of the field' }])
  })

  it('has a change whose record the source deleted before it could be sent, once', async () => {
    const { app, crm, theirs, id } = await openWithContact({ failsWrites: true })
    await app.save(id, { phone: '2' })
    await app.settled()
    crm.remove('contacts', theirs.id)
    await app.poll()
    expect((await app.log()).slice(2)).toMatchObject([{ event: 'lost', field: 'phone', new_value: '2', actor: 'user-ada', reason: 'The source deleted the record' }])
    expect(await app.pending()).toEqual([])
  })
})

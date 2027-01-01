import { describe, expect, it } from 'vitest'
import { postgresTemplateReady } from '../../test-support/postgres-database'
import type { AppOptions } from './synced-app'
import { withApp } from './with-app'

describe.skipIf(!(await postgresTemplateReady('jobs')))('a change the outside system refuses', () => {
  const { openWithContact, failures } = withApp()

  it('waits for its author with the reason when a value is invalid there, while the other field of the same save goes through', async () => {
    const { app, crm, theirs, id } = await openWithContact({ refuses: (body) => (Number(body.score) > 100 ? { field: 'score', why: 'A score is at most 100' } : undefined) })
    await app.save(id, { score: 500, phone: '2' })
    await app.settled()
    await app.poll()
    expect(await app.pending()).toMatchObject([{ field: 'score', state: 'failed', old_value: 1, new_value: 500, error: 'A score is at most 100' }])
    expect(crm.records.contacts.get(theirs.id)).toMatchObject({ score: 1, phone: '2' })
    expect((await app.contact(theirs.id)).score).toBe(500)
    expect(await app.issues()).toMatchObject([{ kind: 'invalid', field: 'score', reason: 'A score is at most 100', new_value: 500, source_value: 1 }])
    const tried = crm.writes().length
    await app.poll()
    expect(crm.writes()).toHaveLength(tried)
    // Its author corrects it with an ordinary save.
    await app.save(id, { score: 90 })
    await app.settled()
    await app.poll()
    expect(crm.records.contacts.get(theirs.id)!.score).toBe(90)
    expect(await app.issues()).toEqual([])
  })

  it('goes back to the source\'s value when its author drops it', async () => {
    const { app, theirs, id } = await openWithContact({ refuses: () => ({ field: 'score', why: 'No' }) })
    await app.save(id, { score: 500 })
    await app.settled()
    await app.settle(id, { score: 'theirs' })
    expect((await app.contact(theirs.id)).score).toBe(1)
    expect(await app.pending()).toEqual([])
  })

  it('is hidden from its author who ignores it, until the source refuses it again, and stays in the admins\' list', async () => {
    const { app, crm, id } = await openWithContact({ refuses: () => ({ field: 'score', why: 'No' }) })
    await app.save(id, { score: 500 })
    await app.settled()
    await app.ignore(id, ['score'])
    await app.poll()
    expect((await app.recordSync(id)).items).toMatchObject([{ state: 'failed', refusal: 'invalid', ignored: true, new_value: 500, source_value: 1 }])
    expect(await app.issues()).toMatchObject([{ kind: 'invalid', field: 'score' }])
    expect(crm.writes()).toHaveLength(1)
    await app.settle(id, { score: 'ours' })
    await app.settled()
    expect(crm.writes()).toHaveLength(2)
    expect((await app.recordSync(id)).items).toMatchObject([{ state: 'failed', ignored: false }])
  })

  it('has the words of the answer as the reason when the app reads none from it, without our request or its status', async () => {
    const { app, id } = await openWithContact({ refuses: () => ({ why: 'No' }) }, { readsRefusals: false })
    await app.save(id, { score: 500 })
    await app.settled()
    expect((await app.recordSync(id)).items).toMatchObject([{ state: 'failed', reason: '{"error":"No"}' }])
  })

  it('waits for its author whatever the source says of it', async () => {
    const { app, crm, id } = await openWithContact({ refuses: () => ({ field: 'score', why: `No\u0000 ${'x'.repeat(996)}😀` }) })
    await app.save(id, { score: 500 })
    await app.settled()
    expect((await app.recordSync(id)).items).toMatchObject([{ state: 'failed', reason: `No ${'x'.repeat(996)}` }])
    expect(crm.writes()).toHaveLength(1)
  })

  it('names one value its author may not set, and sends the rest', async () => {
    const { app, crm, theirs, id } = await openWithContact({ forbids: (_author, body) => (Number(body.score) > 50 ? { field: 'score', why: 'Only managers score above 50' } : undefined) })
    await app.save(id, { score: 60, phone: '2' })
    await app.settled()
    expect(crm.records.contacts.get(theirs.id)).toMatchObject({ score: 1, phone: '2' })
    expect(await app.issues()).toMatchObject([{ kind: 'forbidden', field: 'score', reason: 'Only managers score above 50' }])
  })

  it('keeps showing the refusal, with the value the source has now, when that changes too', async () => {
    const { app, crm, theirs, id } = await openWithContact({ refuses: () => ({ field: 'score', why: 'No' }) })
    await app.save(id, { score: 500 })
    await app.settled()
    crm.update('contacts', theirs.id, { score: 7 })
    await app.poll()
    expect(await app.pending()).toMatchObject([{ state: 'failed', new_value: 500, source_value: 7, error: 'No' }])
    crm.update('contacts', theirs.id, { score: 1 })
    await app.poll()
    expect((await app.recordSync(id)).items).toMatchObject([{ state: 'failed', source_value: 1 }])
  })

  it('is a conflict when its author corrects it after the source changed the field too, which is not sent over', async () => {
    const { app, crm, theirs, id } = await openWithContact({ refuses: (body) => (body.score > 100 ? { field: 'score', why: 'Too high' } : undefined) })
    await app.save(id, { score: 500 })
    await app.settled()
    crm.update('contacts', theirs.id, { score: 7 })
    await app.poll()
    await app.save(id, { score: 50 })
    await app.settled()
    expect(crm.records.contacts.get(theirs.id)!.score).toBe(7)
    expect(await app.pending()).toMatchObject([{ state: 'conflict', new_value: 50, source_value: 7, error: null }])
    await app.settle(id, { score: 'ours' })
    await app.settled()
    expect(crm.records.contacts.get(theirs.id)!.score).toBe(50)
  })

  it('is sent over what the source changed meanwhile once its author corrects it, where ours counts', async () => {
    const { app, crm, theirs, id } = await openWithContact({ refuses: (body) => (body.score > 100 ? { field: 'score', why: 'Too high' } : undefined) }, { conflict: 'ours' })
    await app.save(id, { score: 500 })
    await app.settled()
    crm.update('contacts', theirs.id, { score: 7 })
    await app.poll()
    expect((await app.recordSync(id)).items).toMatchObject([{ state: 'failed', source_value: 7 }])
    await app.save(id, { score: 50 })
    await app.settled()
    expect(crm.records.contacts.get(theirs.id)!.score).toBe(50)
  })

  it('does not hold a value typed while the refused one was on its way', async () => {
    const { app, crm, theirs, id } = await openWithContact({ refuses: (body) => (body.score > 100 ? { field: 'score', why: 'Too high' } : undefined) })
    const held = crm.hold((request) => request.startsWith('PATCH'))
    await app.save(id, { score: 500 })
    await held.arrived
    await app.save(id, { score: 50 })
    held.release()
    await app.settled()
    expect(crm.records.contacts.get(theirs.id)!.score).toBe(50)
    expect(await app.issues()).toEqual([])
  })

  it('waits for a person when the app\'s own code cannot make the request, and the other field and the other records go through', async () => {
    const map: AppOptions['map'] = { email: 'email', score: 'score', phone: { from: 'phone', to: (phone: string) => ({ phone: phone.trim() }) } }
    const { app, crm, theirs, id } = await openWithContact({}, { map })
    const other = crm.create('contacts', { email: 'two@crm.test' })
    await app.poll()
    const { id: otherId } = await app.contact(other.id)
    const held = crm.hold((request) => request.startsWith('GET /contacts?ids='))
    await app.save(id, { phone: null, score: 2 })
    await held.arrived
    await app.save(otherId, { phone: ' 2 ' })
    held.release()
    await app.settled()
    expect([theirs, other].map((one) => crm.records.contacts.get(one.id))).toMatchObject([{ phone: '1', score: 2 }, { phone: '2' }])
    expect(await app.issues()).toMatchObject([{ kind: 'invalid', field: 'phone', record_key: String(id), reason: 'It was not sent, as this app could not make the request for it' }])
    expect(await failures()).toEqual([expect.stringContaining('phone.trim')])
    await app.poll()
    expect(crm.writes()).toHaveLength(2)
  })

  it('waits for a person when the app\'s own code cannot read the refusal', async () => {
    const { app, crm, id } = await openWithContact({ refuses: () => ({ why: 'No' }) }, { refusal: ({ body }) => ({ reason: body.errors[0].message }) })
    await app.save(id, { score: 500 })
    await app.settled()
    expect(await app.issues()).toMatchObject([{ kind: 'invalid', field: 'score' }])
    expect(await failures()).toHaveLength(1)
    await app.poll()
    expect(crm.writes()).toHaveLength(1)
  })

  it('waits for its author when the record is gone there', async () => {
    const { app, crm, theirs, id } = await openWithContact({ hiddenDeletes: true })
    crm.remove('contacts', theirs.id)
    await app.save(id, { phone: '2' })
    await app.settled()
    expect((await app.issues()).map((one) => one.kind)).toEqual(['gone'])
  })
})

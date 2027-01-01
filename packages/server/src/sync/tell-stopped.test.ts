import { describe, expect, it, vi } from 'vitest'
import type { Db } from '@protobase/query'
import { syncSource } from '@protobase/schema'
import type { SendNotification } from '../notifications/send-input'
import { tellStopped } from './tell-stopped'

const db = { transaction: () => ({ execute: (run: (trx: string) => Promise<void>) => run('trx') }) } as unknown as Db
const sourceOf = (tell?: () => readonly string[]) => syncSource({ name: 'crm', url: 'https://crm.test', every: '1 minute', ...(tell && { tell }) })
const sending = () => vi.fn<SendNotification>(async () => {})

describe('telling that a source stopped', () => {
  it('reaches the admins, or whom the source names in their place, by the name it has without a label', async () => {
    const send = sending()
    const tell = tellStopped({ send, admins: async () => ['ada'] })
    await tell(db, sourceOf(), { cause: 'silent', sends: false })
    await tell(db, sourceOf(() => ['ben']), { cause: 'silent', sends: false })
    expect(send.mock.calls.map(([, to]) => to)).toEqual([{ userIds: ['ada'], inbox: true }, { userIds: ['ben'], inbox: true }])
    expect(send.mock.calls[0]![2]).toMatchObject({ title: 'The connection with crm stopped working', body: expect.stringContaining('crm does not answer.') })
  })

  it('reaches each once, in as many sends as they need', async () => {
    const send = sending()
    const ids = Array.from({ length: 1500 }, (_, n) => `user-${n}`)
    await tellStopped({ send })(db, sourceOf(() => [...ids, ...ids]), { cause: 'error', sends: false })
    expect(send.mock.calls.map(([, to]) => to.userIds!.length)).toEqual([1000, 500])
    expect(new Set(send.mock.calls.flatMap(([, to]) => to.userIds!)).size).toBe(1500)
  })

  it('says of a source that lists far fewer records that none was deleted', async () => {
    const send = sending()
    await tellStopped({ send, admins: async () => ['ada'] })(db, sourceOf(), { cause: 'fewer', sends: false })
    expect(send.mock.calls[0]![2]).toMatchObject({ title: 'crm suddenly lists far fewer records', body: 'None was deleted here. Check whether this app may still see all of them.' })
  })

  it('tells nobody when there is nobody, or no notifications', async () => {
    const send = sending()
    const asked = vi.fn(async () => ['ada'])
    await tellStopped({ send })(db, sourceOf(), { cause: 'silent', sends: false })
    await tellStopped({ send, admins: async () => [] })(db, sourceOf(), { cause: 'silent', sends: false })
    await tellStopped({ admins: asked })(db, sourceOf(), { cause: 'silent', sends: false })
    expect([send.mock.calls.length, asked.mock.calls.length]).toEqual([0, 0])
  })
})

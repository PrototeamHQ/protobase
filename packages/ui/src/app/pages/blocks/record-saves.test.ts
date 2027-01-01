import { describe, expect, it, onTestFinished } from 'vitest'
import { etagToSend, keepSaved, queueSave, type RecordSaves } from './record-saves'

describe("a record's saves", () => {
  it("send the last save's ETag while the page shows the version it went over or the one it gave", () => {
    const saves: RecordSaves = { chain: Promise.resolve(), saved: { over: new Set(['"v1"']), etag: '"v2"' } }
    expect(etagToSend(saves, '"v1"')).toBe('"v2"')
    expect(etagToSend(saves, '"v2"')).toBe('"v2"')
  })

  it("send the page's ETag once it read a newer version, and once a refusal cleared the last", () => {
    expect(etagToSend({ chain: Promise.resolve(), saved: { over: new Set(['"v1"']), etag: '"v2"' } }, '"v9"')).toBe('"v9"')
    expect(etagToSend({ chain: Promise.resolve() }, '"v3"')).toBe('"v3"')
    expect(etagToSend({ chain: Promise.resolve() }, undefined)).toBe('*')
  })

  it('go on from one another while the page still shows the version from before the first', () => {
    const saves: RecordSaves = { chain: Promise.resolve() }
    keepSaved(saves, { shown: 'v0', sent: etagToSend(saves, 'v0'), given: 'v1' })
    keepSaved(saves, { shown: 'v0', sent: etagToSend(saves, 'v0'), given: 'v2' })
    expect(etagToSend(saves, 'v0')).toBe('v2')
    expect(etagToSend(saves, 'v1')).toBe('v2')
    expect(etagToSend(saves, 'v2')).toBe('v2')
  })

  it("forget the versions before someone else's once a save went over that one", () => {
    const saves: RecordSaves = { chain: Promise.resolve() }
    keepSaved(saves, { shown: 'v0', sent: 'v0', given: 'v1' })
    expect(etagToSend(saves, 'theirs')).toBe('theirs')
    keepSaved(saves, { shown: 'theirs', sent: 'theirs', given: 'v3' })
    expect(etagToSend(saves, 'theirs')).toBe('v3')
    expect(etagToSend(saves, 'v0')).toBe('v0')
  })

  it('run one after another, and a save that failed leaves the next ones to run', async () => {
    const saves: RecordSaves = { chain: Promise.resolve() }
    const ran: string[] = []
    const lost = queueSave(saves, async () => {
      ran.push('first')
      throw new TypeError('Failed to fetch')
    })
    const next = queueSave(saves, async () => {
      ran.push('second')
      return 'saved'
    })
    await expect(lost).rejects.toThrow('Failed to fetch')
    expect(await next).toBe('saved')
    expect(ran).toEqual(['first', 'second'])
  })

  it('leaves an error nobody takes to the page, as a failure of the app must show somewhere', async () => {
    const unhandled: unknown[] = []
    const reported = new Promise<void>((resolve) => {
      const heard = (reason: unknown) => {
        unhandled.push(reason)
        resolve()
      }
      process.on('unhandledRejection', heard)
      onTestFinished(() => void process.off('unhandledRejection', heard))
    })
    const saves: RecordSaves = { chain: Promise.resolve() }
    const error = new TypeError('x is undefined')
    void queueSave(saves, () => Promise.reject(error))
    expect(await queueSave(saves, async () => 'saved')).toBe('saved')
    // The runtime says when it reports one: it may be later than the next timer
    await reported
    expect(unhandled).toEqual([error])
  })
})

import { describe, expect, it } from 'vitest'
import { etagToSend, queueSave, type RecordSaves } from './record-saves'

describe("a record's saves", () => {
  it("send the last save's ETag while the page shows the version it went over or the one it gave", () => {
    const saves: RecordSaves = { chain: Promise.resolve(), saved: { over: '"v1"', etag: '"v2"' } }
    expect(etagToSend(saves, '"v1"')).toBe('"v2"')
    expect(etagToSend(saves, '"v2"')).toBe('"v2"')
  })

  it("send the page's ETag once it read a newer version, and once a refusal cleared the last", () => {
    expect(etagToSend({ chain: Promise.resolve(), saved: { over: '"v1"', etag: '"v2"' } }, '"v9"')).toBe('"v9"')
    expect(etagToSend({ chain: Promise.resolve() }, '"v3"')).toBe('"v3"')
    expect(etagToSend({ chain: Promise.resolve() }, undefined)).toBe('*')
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
})

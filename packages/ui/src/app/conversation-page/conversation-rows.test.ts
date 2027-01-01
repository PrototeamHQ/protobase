import { describe, expect, it } from 'vitest'
import { messageRows } from '../conversation/thread-items'
import type { ToolCall } from '../conversation/tool-calls'
import { conversationRows, firstUnreadKey, highestKey, withCalls } from './conversation-rows'

const fields = { key: (row: Record<string, unknown>) => String(row.id), sender: 'author_id' }
const message = (id: number, author: string, sentAt: string) => ({ id, author_id: author, sent_at: sentAt })
// 27 Oct 2026, noon UTC
const now = Date.parse('2026-10-27T12:00:00Z')

const shape = (rows: ReturnType<typeof conversationRows>) => rows.map((row) => (row.kind === 'message' ? `${row.key}${row.continued ? '+' : ''}` : row.kind === 'day' ? `[${row.label}]` : row.kind === 'call' ? row.name : '[new]'))

describe('conversationRows', () => {
  it("groups one author's quick run of messages, and starts anew after five minutes or another author", () => {
    const rows = [
      message(1, 'maya', '2026-10-27T09:00:00Z'),
      message(2, 'maya', '2026-10-27T09:04:59Z'),
      message(3, 'maya', '2026-10-27T09:10:00Z'),
      message(4, 'sam', '2026-10-27T09:10:30Z'),
      message(5, 'maya', '2026-10-27T09:11:00Z'),
    ]
    expect(shape(conversationRows(messageRows(rows, 'sent_at'), fields, undefined, now))).toEqual(['[Today]', '1', '2+', '3', '4', '5'])
  })

  it('puts a day divider where a day begins, which also ends a run', () => {
    const rows = [message(1, 'maya', '2026-10-26T23:58:00Z'), message(2, 'maya', '2026-10-27T00:01:00Z')]
    const zoned = conversationRows(messageRows(rows, 'sent_at'), fields, undefined, now).filter((row) => row.kind === 'day')
    // Whether 23:58 UTC is another day depends on the viewer's zone; a day divider never leaves a message continued
    const lines = conversationRows(messageRows(rows, 'sent_at'), fields, undefined, now)
    if (zoned.length === 2) expect(shape(lines)).toEqual(['[Yesterday]', '1', '[Today]', '2'])
    else expect(lines.at(-1)).toMatchObject({ kind: 'message', continued: true })
  })

  it('puts the "New messages" line above its message, which then starts a run of its own', () => {
    const rows = [message(1, 'maya', '2026-10-27T09:00:00Z'), message(2, 'maya', '2026-10-27T09:01:00Z')]
    expect(shape(conversationRows(messageRows(rows, 'sent_at'), fields, '2', now))).toEqual(['[Today]', '1', '[new]', '2'])
  })

  it('names the author of a relation as the list labels it', () => {
    const [, first] = conversationRows(messageRows([{ id: 1, author_id: { id: 'u-1', name: 'Maya' }, sent_at: '2026-10-27T09:00:00Z' }], 'sent_at'), fields, undefined, now)
    expect(first).toMatchObject({ kind: 'message', author: { id: 'u-1', name: 'Maya' } })
  })
})

describe('conversationRows with tool calls', () => {
  const call = (id: number, time: string): ToolCall => ({ kind: 'call', key: `call:${id}`, name: 'find_customer', time })

  it('draws a call between the messages, which ends a run of one author and opens a day of its own', () => {
    const [first, second] = messageRows([message(1, 'bot', '2026-10-27T09:00:00Z'), message(2, 'bot', '2026-10-27T09:01:00Z')], 'sent_at')
    expect(shape(conversationRows([first!, call(7, '2026-10-27T09:00:30Z'), second!], fields, undefined, now))).toEqual(['[Today]', '1', 'find_customer', '2'])
    expect(shape(conversationRows([call(7, '2026-10-25T09:00:00Z'), first!], fields, undefined, now)).slice(1)).toEqual(['find_customer', '[Today]', '1'])
  })
})

describe('withCalls', () => {
  const call = (id: number, time: string): ToolCall => ({ kind: 'call', key: `call:${id}`, name: `call ${id}`, time })
  const [older, newer] = messageRows([message(1, 'sam', '2026-10-27T09:00:00Z'), message(2, 'sam', '2026-10-27T09:10:00Z')], 'sent_at')
  const keys = (entries: ReturnType<typeof withCalls>) => entries.map((entry) => (entry.kind === 'call' ? entry.name : String(entry.row.id)))

  it('shows a message with a full page of calls after it, so it is never read unseen', () => {
    const calls = Array.from({ length: 50 }, (_, index) => call(51 - index, new Date(Date.parse('2026-10-27T10:00:00Z') - index * 1000).toISOString()))
    expect(keys(withCalls({ items: [older!], more: false }, calls))).toEqual([...calls.map(({ name }) => name), '1'])
  })

  it('holds back the calls older than the oldest loaded message, while earlier messages are left', () => {
    const calls = [call(2, '2026-10-27T09:10:00Z'), call(1, '2026-10-27T09:05:00Z')]
    expect(keys(withCalls({ items: [newer!], more: true }, calls))).toEqual(['call 2', '2'])
    expect(keys(withCalls({ items: [newer!, older!], more: false }, calls))).toEqual(['call 2', '2', 'call 1', '1'])
  })
})

describe('firstUnreadKey', () => {
  const rows = [message(10, 'sam', 'a'), message(11, 'me', 'b'), message(12, 'sam', 'c'), message(13, 'sam', 'd')]

  it("is the first message after the read position that someone else wrote", () => {
    expect(firstUnreadKey(rows, fields, 10, 'me', false)).toBe('12')
    expect(firstUnreadKey(rows, fields, 0, 'me', false)).toBe('10')
  })

  it('is none when everything is read, or only the reader wrote since', () => {
    expect(firstUnreadKey(rows, fields, 13, 'me', false)).toBeUndefined()
    expect(firstUnreadKey(rows.slice(0, 2), fields, 10, 'me', false)).toBeUndefined()
  })

  it('is none when the first loaded message is unread and earlier ones are not loaded, rather than a line in the wrong place', () => {
    expect(firstUnreadKey(rows, fields, 0, 'me', true)).toBeUndefined()
    expect(firstUnreadKey(rows, fields, 10, 'me', true)).toBe('12')
  })

  it('is none when earlier messages are not loaded and the loaded ones start past the read position, wherever the match is', () => {
    const mineFirst = [message(10, 'me', 'a'), message(11, 'sam', 'b')]
    expect(firstUnreadKey(mineFirst, fields, 5, 'me', true)).toBeUndefined()
    expect(firstUnreadKey(mineFirst, fields, 5, 'me', false)).toBe('11')
    expect(firstUnreadKey(mineFirst, fields, 10, 'me', true)).toBe('11')
  })
})

describe('highestKey', () => {
  it('is the highest key, not the newest by time', () => {
    expect(highestKey([message(12, 'sam', '2026-10-27T09:00:00Z'), message(14, 'sam', '2026-10-27T09:01:00Z'), message(13, 'sam', '2026-10-27T09:02:00Z')], fields.key)).toBe(14)
    expect(highestKey([], fields.key)).toBeUndefined()
  })
})

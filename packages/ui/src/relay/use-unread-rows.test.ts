import { describe, expect, it } from 'vitest'
import { unreadMarksOf } from './use-unread-rows'

const channels = { resource: 'unreads', field: 'channel_id', lastRead: 'last_read_id', mentions: 'mention_count', latest: { resource: 'channel_heads', field: 'channel_id', message: 'last_message_id' } }

describe('unreadMarksOf', () => {
  it('marks a record unread while its newest message is past the last one the reader read', () => {
    const marks = [
      { channel_id: 1, last_read_id: '10', mention_count: '0' },
      { channel_id: 2, last_read_id: '12', mention_count: '0' },
      { channel_id: 3, last_read_id: null, mention_count: '2' },
      { channel_id: null, direct_message_id: 4, last_read_id: null, mention_count: '1' },
    ]
    const newest = [
      { channel_id: 1, last_message_id: '11' },
      { channel_id: 2, last_message_id: '12' },
      { channel_id: 3, last_message_id: '1' },
    ]
    expect(unreadMarksOf(channels, marks, newest)).toEqual({ 1: { unread: true, mentions: 0 }, 2: { unread: false, mentions: 0 }, 3: { unread: true, mentions: 2 } })
  })

  it('compares message keys past the safe integers exactly', () => {
    const marks = [{ channel_id: 1, last_read_id: '9007199254740992', mention_count: '0' }]
    expect(unreadMarksOf(channels, marks, [{ channel_id: 1, last_message_id: '9007199254740993' }])).toEqual({ 1: { unread: true, mentions: 0 } })
  })

  it('without the newest messages, marks a record unread while it has mentions', () => {
    const directs = { resource: 'unreads', field: 'direct_message_id', lastRead: 'last_read_id', mentions: 'mention_count' }
    const marks = [
      { direct_message_id: 4, last_read_id: '3', mention_count: '1' },
      { direct_message_id: 5, last_read_id: '3', mention_count: '0' },
    ]
    expect(unreadMarksOf(directs, marks, [])).toEqual({ 4: { unread: true, mentions: 1 }, 5: { unread: false, mentions: 0 } })
  })
})

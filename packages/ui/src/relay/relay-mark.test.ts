import { describe, expect, it } from 'vitest'
import { relayMark } from './relay-mark'

const none = { kept: undefined, counted: undefined, active: false, muted: false, typed: false }

describe('relayMark', () => {
  it('draws an unread record bold with its count of unread messages, or of mentions for a kept mark', () => {
    expect(relayMark({ ...none, counted: 3 })).toEqual({ strong: true, count: 3, label: '3 unread messages' })
    expect(relayMark({ ...none, kept: { unread: true, mentions: 2 } })).toEqual({ strong: true, count: 2, label: '2 mentions' })
    expect(relayMark({ ...none, kept: { unread: true, mentions: 0 } })).toEqual({ strong: true })
  })

  it('marks nothing read, or the one open', () => {
    expect(relayMark({ ...none, counted: 0 })).toBeUndefined()
    expect(relayMark({ ...none, kept: { unread: true, mentions: 2 }, active: true })).toBeUndefined()
  })

  it('draws a muted record dimmed and never bold, keeping only its count of mentions', () => {
    expect(relayMark({ ...none, counted: 3, muted: true })).toEqual({ strong: false, muted: true })
    expect(relayMark({ ...none, kept: { unread: true, mentions: 2 }, muted: true })).toEqual({ strong: false, muted: true, count: 2, label: '2 mentions' })
    expect(relayMark({ ...none, muted: true, active: true })).toEqual({ strong: false, muted: true })
  })

  it('says someone types', () => {
    expect(relayMark({ ...none, typed: true })).toEqual({ typing: true })
    expect(relayMark({ ...none, typed: true, muted: true })).toEqual({ strong: false, muted: true, typing: true })
  })
})

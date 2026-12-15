import { describe, expect, it } from 'vitest'
import { mutedKeys, ownSettingsFilter } from './use-muted-records'

const setting = { field: 'channel_id', muted: 'muted' }

describe('ownSettingsFilter', () => {
  it("reads the reader's own settings of the listed records alone", () => {
    expect(ownSettingsFilter(setting, 'user_id', 'u1', ['1', '2'])).toBe('user_id = "u1" AND in(channel_id, "1", "2")')
  })
})

describe('mutedKeys', () => {
  it('holds the records whose setting is muted', () => {
    const rows = [
      { channel_id: 1, muted: true },
      { channel_id: 2, muted: false },
      { channel_id: 3, muted: null },
      { channel_id: null, muted: true },
    ]
    expect(mutedKeys(setting, rows)).toEqual(new Set(['1']))
  })

  it('is empty without a muted field', () => {
    expect(mutedKeys({ field: 'channel_id' }, [{ channel_id: 1, muted: true }])).toEqual(new Set())
  })
})

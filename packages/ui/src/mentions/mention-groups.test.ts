import { describe, expect, it } from 'vitest'
import { matchingGroups, mentionedGroups, mentionOptions } from './mention-groups'

const groups = [
  { key: 'channel', label: 'Notify everyone in the conversation' },
  { key: 'here', label: 'Notify everyone online' },
]

describe('matchingGroups', () => {
  it('keeps the groups whose key starts with what is typed, ignoring case', () => {
    expect(matchingGroups(groups, '')).toEqual(groups)
    expect(matchingGroups(groups, 'HE')).toEqual([groups[1]])
    expect(matchingGroups(groups, 'nel')).toEqual([])
  })
})

describe('mentionOptions', () => {
  it('lists the matching groups above the people', () => {
    expect(mentionOptions(groups, 'h', [{ id: 'u1', name: 'Hana' }])).toEqual([
      { kind: 'group', group: groups[1] },
      { kind: 'person', user: { id: 'u1', name: 'Hana' } },
    ])
  })
})

describe('mentionedGroups', () => {
  it('keeps the groups written as a word of their own, each once, in their order', () => {
    expect(mentionedGroups('@here and @channel, @here again', groups)).toEqual(['channel', 'here'])
    expect(mentionedGroups('mail me@here.example or @heretic', groups)).toEqual([])
    expect(mentionedGroups('nothing', [])).toEqual([])
  })

  it('reads a key with a hyphen whole, not as a shorter key', () => {
    const teams = [...groups, { key: 'here-team', label: 'Notify the team online' }]
    expect(mentionedGroups('@here-other and @here-team', teams)).toEqual(['here-team'])
  })
})

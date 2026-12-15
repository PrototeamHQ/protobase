import { describe, expect, it } from 'vitest'
import { rowPeople, rowPeopleWords } from './row-people'

const names: Record<string, string> = { ann: 'Ann', bo: 'Bo' }
const nameOf = (id: string) => names[id] ?? 'Unknown member'
const busy = { userId: 'ann', availability: 'busy', text: 'In a meeting', clearsAt: null } as const

describe('rowPeople', () => {
  it('gives each person their presence and status, leaving out what the app gives none of', () => {
    expect(rowPeople(['ann', 'bo'], { ann: 'online' }, [busy])).toEqual([
      { id: 'ann', person: { status: busy, presence: 'online' } },
      { id: 'bo', person: {} },
    ])
  })
})

describe('rowPeopleWords', () => {
  it("says one person's presence and status alone, as the row's title names them", () => {
    expect(rowPeopleWords(rowPeople(['ann'], { ann: 'online' }, [busy]), nameOf)).toBe('Online, Busy, In a meeting')
  })

  it('names each of several people before their presence and status', () => {
    expect(rowPeopleWords(rowPeople(['ann', 'bo'], { ann: 'online', bo: 'away' }, [busy]), nameOf)).toBe('Ann, Online, Busy, In a meeting; Bo, Away')
  })

  it('says nothing when nothing is known of anyone', () => {
    expect(rowPeopleWords(rowPeople(['ann', 'bo'], undefined, undefined), nameOf)).toBe('')
    expect(rowPeopleWords(rowPeople(['ann'], undefined, undefined), nameOf)).toBe('')
  })
})

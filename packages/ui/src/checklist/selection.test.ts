import { describe, expect, it } from 'vitest'
import { checklistSelection } from './selection'

const first = { id: 1, name: 'First' }
const second = { id: 2, name: 'Second' }
const both = { id: 'both', name: 'Both', coversAll: true }
const choices = [first, both, second]

describe('a choice that covers the rest', () => {
  it('comes first, includes itself and restores the previous ticks', () => {
    const before = checklistSelection(choices, ['2'])
    expect(before.ordered).toEqual([both, first, second])
    const selected = before.toggle(both, [])
    expect(selected).toEqual(['both', '1', '2'])
    const during = checklistSelection(choices, selected)
    expect(during.covered).toBe(true)
    expect(during.toggle(first, [])).toEqual(selected)
    expect(during.toggle(both, [...before.checked])).toEqual(['2'])
  })

  it('covers new boxes when the starting selection includes its id', () => {
    const selection = checklistSelection(choices, ['both', '1'])
    expect([...selection.checked]).toEqual(['both', '1', '2'])
    expect(selection.toggle(both, [])).toEqual([])
  })

  it('keeps individual ticks independent even when every other box is ticked', () => {
    const selection = checklistSelection(choices, ['1', '2'])
    expect(selection.covered).toBe(false)
    expect(selection.toggle(first, [])).toEqual(['2'])
    expect(checklistSelection([first, second], ['2']).toggle(first, [])).toEqual(['2', '1'])
  })
})

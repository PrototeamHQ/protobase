import { describe, expect, it } from 'vitest'
import { createReadStates } from './read-states'

const state = (value: unknown) => ({ loading: false, refreshing: false, failed: false, value })

describe('read states', () => {
  it('read a name as its newest read, and the one before once that goes', () => {
    const reads = createReadStates()
    const page = Symbol('page')
    const dialog = Symbol('dialog')
    reads.publish('devices', page, state('page'))
    reads.publish('devices', dialog, state('dialog'))
    expect(reads.get(['devices', 'value'])).toBe('dialog')
    // The page's read draws again under the dialog: it keeps its place
    reads.publish('devices', page, state('page, again'))
    expect(reads.get(['devices', 'value'])).toBe('dialog')
    reads.withdraw('devices', dialog)
    expect(reads.get(['devices', 'value'])).toBe('page, again')
    reads.withdraw('devices', page)
    expect(reads.current()).toEqual({})
  })
})

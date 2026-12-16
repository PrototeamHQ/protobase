import { describe, expect, it } from 'vitest'
import { swapDecision } from './swap-decision'

const at = { current: null, next: null }

describe('swapDecision', () => {
  it('takes a release the app does not have, for its next cold start', () => {
    expect(swapDecision({ ...at, served: 'b' })).toEqual({ kind: 'take' })
    expect(swapDecision({ ...at, current: 'a', next: 'a', served: 'b' })).toEqual({ kind: 'take' })
  })

  it('changes nothing for the release the app runs or runs next', () => {
    expect(swapDecision({ ...at, current: 'b', next: 'b', served: 'b' })).toEqual({ kind: 'none' })
    expect(swapDecision({ ...at, next: 'b', served: 'b' })).toEqual({ kind: 'none' })
  })

  it('never goes back to the built-in files without an answer', () => {
    expect(swapDecision({ ...at, current: 'a', next: 'a', served: undefined })).toEqual({ kind: 'none' })
  })
})

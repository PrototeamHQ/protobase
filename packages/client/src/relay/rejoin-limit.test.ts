import { describe, expect, it } from 'vitest'
import { quickRejoins, rejoinLimit, rejoinWindowMs } from './rejoin-limit'

describe('rejoinLimit', () => {
  it('rejoins at once for a few revocations in a row, and again once they are a window apart', () => {
    let now = 0
    const quick = rejoinLimit(() => now)
    const answers = Array.from({ length: quickRejoins + 1 }, () => {
      now += 1000
      return quick()
    })
    expect(answers).toEqual([...Array.from({ length: quickRejoins }, () => true), false])
    now += rejoinWindowMs
    expect(quick()).toBe(true)
  })
})

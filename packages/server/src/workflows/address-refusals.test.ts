import { describe, expect, it } from 'vitest'
import { countingLimiter } from '../limits/testing/counting-limiter'
import { HttpProblem } from '../problem'
import { addressRefusals } from './address-refusals'

const problem = () => new HttpProblem(404, 'not-found', 'Not Found', 'There is no webhook at this address')

describe('addressRefusals', () => {
  it('counts only the problems marked as refusals, each under its address, and makes an address wait at the max', async () => {
    const { limiter, keys } = countingLimiter()
    const refusals = addressRefusals(limiter, 'hooks-refusals', 2)
    await refusals.charge(problem())
    expect(keys).toEqual([])
    await refusals.charge(refusals.refused('203.0.113.7')(problem()))
    expect(await refusals.wait('203.0.113.7')).toBe(0)
    await refusals.charge(refusals.refused('203.0.113.7')(problem()))
    expect(await refusals.wait('203.0.113.7')).toBe(60)
    expect(await refusals.wait('198.51.100.1')).toBe(0)
    expect(keys).toEqual(['hooks-refusals|203.0.113.7', 'hooks-refusals|203.0.113.7'])
  })
})

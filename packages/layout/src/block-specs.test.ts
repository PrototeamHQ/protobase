import { describe, expect, it } from 'vitest'
import { blockSpecs, propProblems } from './block-specs'

describe('pictured choices', () => {
  const shop = { id: 'shop', name: 'Shop', images: ['/shots/shop.png'] }
  it("take a Select's choices pictures, and refuse them elsewhere", () => {
    expect(propProblems(blockSpecs.Select!, { name: 'start', label: 'Start from', choices: [shop] }, 0)).toEqual([])
    expect(propProblems(blockSpecs.Select!, { name: 'start', label: 'Start from', choices: [{ ...shop, images: [7] }] }, 0)[0]).toMatch(/"choices"/)
    expect(propProblems(blockSpecs.Segmented!, { name: 'start', label: 'Start', choices: [shop] }, 0)[0]).toMatch(/"choices"/)
  })
})

describe("an action's own failure", () => {
  it('shows below its button, and is no other place', () => {
    expect(propProblems(blockSpecs.Action!, { name: 'redeploy', failure: 'below', report: true }, 0)).toEqual([])
    expect(propProblems(blockSpecs.Action!, { name: 'redeploy', failure: 'toast' }, 0)[0]).toMatch(/"failure"/)
  })
})

describe('an action that asks in a popover', () => {
  it('takes popover or inline and its keep label, and nothing else', () => {
    expect(propProblems(blockSpecs.Action!, { name: 'cancel_plan', ask: 'popover', keep: 'Keep plan' }, 0)).toEqual([])
    expect(propProblems(blockSpecs.Action!, { name: 'unlink', ask: 'inline' }, 0)).toEqual([])
    expect(propProblems(blockSpecs.Action!, { name: 'cancel_plan', ask: 'modal' }, 0)[0]).toMatch(/"ask"/)
  })
})

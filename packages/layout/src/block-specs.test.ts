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

describe('a ChoiceButton', () => {
  it('answers with text, a number, true or false', () => {
    for (const value of ['plan-pro', 7, true, false]) expect(propProblems(blockSpecs.ChoiceButton!, { name: 'plan', value, label: 'Choose' }, 0)).toEqual([])
    expect(propProblems(blockSpecs.ChoiceButton!, { name: 'plan', value: null, label: 'Choose' }, 0)[0]).toMatch(/"value"/)
  })
})

describe('an action that asks in a popover', () => {
  it('takes popover and its keep label, and nothing else', () => {
    expect(propProblems(blockSpecs.Action!, { name: 'cancel_plan', ask: 'popover', keep: 'Keep plan' }, 0)).toEqual([])
    expect(propProblems(blockSpecs.Action!, { name: 'cancel_plan', ask: 'modal' }, 0)[0]).toMatch(/"ask"/)
  })
})

describe("a log's title and box", () => {
  it('takes a level-2 or level-3 title, a box name and a failure that replaces its lines', () => {
    expect(propProblems(blockSpecs.LogStream!, { function: 'build-log', title: 'Log', titleLevel: 2, box: true, boxLabel: 'build-log', failure: 'replace' }, 0)).toEqual([])
    expect(propProblems(blockSpecs.LogStream!, { function: 'build-log', titleLevel: 4 }, 0)[0]).toMatch(/"titleLevel"/)
    expect(propProblems(blockSpecs.LogStream!, { function: 'build-log', failure: 'toast' }, 0)[0]).toMatch(/"failure"/)
  })
})

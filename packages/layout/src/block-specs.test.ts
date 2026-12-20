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

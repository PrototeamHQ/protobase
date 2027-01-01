import { describe, expect, it } from 'vitest'
import { goneAfter, newCodes, type InView } from './new-codes'

const nothing: InView = new Map()

describe('newCodes', () => {
  it('counts a code once while it stays before the camera, however long', () => {
    let inView = nothing
    const fresh: string[] = []
    for (let now = 0; now < goneAfter * 5; now += 200) {
      const next = newCodes(inView, ['5901234123457'], now)
      inView = next.inView
      fresh.push(...next.fresh)
    }
    expect(fresh).toEqual(['5901234123457'])
  })

  it('does not count it again after a picture that came out unsharp', () => {
    const first = newCodes(nothing, ['A'], 0)
    const unsharp = newCodes(first.inView, [], 300)
    expect(newCodes(unsharp.inView, ['A'], 600).fresh).toEqual([])
  })

  it('counts it again once it was taken away and shown again', () => {
    const first = newCodes(nothing, ['A'], 0)
    const away = newCodes(first.inView, [], goneAfter)
    expect(newCodes(away.inView, ['A'], goneAfter + 200).fresh).toEqual(['A'])
  })

  it('counts two codes in one picture each, and one read twice in it once', () => {
    expect(newCodes(nothing, ['A', 'B', 'A'], 0).fresh).toEqual(['A', 'B'])
  })
})

import { describe, expect, it } from 'vitest'
import { spreadPins } from './spread-pins'

const box = (left: number, top: number, width = 44, height = 44) => ({ left, top, width, height })

describe('pins that would cover each other', () => {
  it('stay where they are when none does', () => {
    expect(spreadPins([box(0, 0), box(44, 0), box(0, 44)], 200)).toEqual([0, 0, 0])
  })

  it('go to the nearest free place, the first one keeping its own', () => {
    expect(spreadPins([box(0, 0), box(0, 0), box(10, 10)], 200)).toEqual([0, 48, 86])
    expect(spreadPins([box(0, 156), box(0, 156)], 200)).toEqual([0, -48])
    expect(spreadPins([box(0, 60), box(0, 50)], 200)).toEqual([0, -38])
  })

  it('stay inside the picture where they fit, and start at its top where they do not', () => {
    expect(spreadPins([box(0, 50, 200, 100)], 120)).toEqual([-30])
    expect(spreadPins([box(0, -10)], 120)).toEqual([10])
    expect(spreadPins([box(0, 50, 200, 150)], 120)).toEqual([-50])
  })

  it('go below a picture without room for them', () => {
    expect(spreadPins([box(0, 0, 200, 80), box(0, 0, 200, 80), box(0, 0, 200, 80)], 100)).toEqual([0, 104, 188])
  })
})

import { describe, expect, it } from 'vitest'
import { frameHeight } from './frame-height'

describe('frameHeight', () => {
  it('follows the page within the declared range', () => {
    expect(frameHeight({ min: 240 }, undefined, 900)).toBe(240)
    expect(frameHeight({ min: 240 }, 100, 900)).toBe(240)
    expect(frameHeight({ min: 240 }, 1200.4, 900)).toBe(1201)
    expect(frameHeight({ min: 240, max: 600 }, 1200, 900)).toBe(600)
    expect(frameHeight({ min: 240, max: '80vh' }, 1200, 900)).toBe(720)
  })

  it('never draws below its least, though the window is small', () => {
    expect(frameHeight({ min: 360, max: '50vh' }, 1200, 400)).toBe(360)
  })
})

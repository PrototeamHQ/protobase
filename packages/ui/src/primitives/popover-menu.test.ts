import { describe, expect, it } from 'vitest'
import { placeMenu } from './popover-menu'

describe('placeMenu', () => {
  const viewport = { width: 400, height: 600 }
  const topOf = (buttonTop: number, height: number, above: boolean) => placeMenu({ top: buttonTop, bottom: buttonTop + 20, right: 300 }, { width: 200, height }, viewport, above).top

  it('opens on the side asked for where it fits, else on the other', () => {
    expect(topOf(300, 100, false)).toBe(324)
    expect(topOf(300, 100, true)).toBe(196)
    expect(topOf(550, 100, false)).toBe(446)
    expect(topOf(50, 100, true)).toBe(74)
  })

  it.each([false, true])('keeps the whole menu in the viewport where it fits on neither side, above: %s', (above) => {
    for (const height of [400, 592]) expect(topOf(300, height, above)).toBe(4)
  })
})

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reportHeight } from './auto-height'

// jsdom lays nothing out: the root's own box and the body's scroll height are given, and a resize is told by hand
const page = { root: 0, body: 0 }
let resize = () => {}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    constructor(told: () => void) {
      resize = told
    }
    observe() {}
    disconnect() {}
  })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const box = (this as HTMLElement).dataset?.box
    if (box !== undefined) {
      const bottom = box === 'window' ? window.innerHeight : Number(box)
      return { top: 0, bottom, height: bottom } as DOMRect
    }
    return { top: this === document.body ? 8 : 0, height: this === document.documentElement ? page.root : 0 } as DOMRect
  })
  vi.spyOn(document.body, 'scrollHeight', 'get').mockImplementation(() => page.body)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('the height a frame reports', () => {
  it("is the taller of the page's own box and what reaches out of the body, and follows it down again", () => {
    const heights: number[] = []
    Object.assign(page, { root: 116.4, body: 90 })
    const stop = reportHeight((height) => heights.push(height))
    page.body = 300
    resize()
    page.body = 90
    resize()
    expect(heights).toEqual([117, 308, 117])
    stop()
  })

  it('stops growing with a page made taller than its window, until it grows by more', async () => {
    const heights: number[] = []
    // A box of 100vh in the body's margins: 16 more than the window, which the host makes as tall as each report
    Object.assign(page, { root: 166, body: 0 })
    const stop = reportHeight((height) => {
      heights.push(height)
      page.root = height + 16
    })
    for (let i = 0; i < 100; i++) resize()
    expect(heights.length).toBeLessThan(15)
    const settled = heights.length
    page.root = 400
    document.body.append('A line')
    await Promise.resolve()
    expect(heights.slice(settled)).toEqual([400])
    stop()
  })

  it('stays stopped while such a page only redraws, such as a clock', async () => {
    const heights: number[] = []
    Object.assign(page, { root: 166, body: 0 })
    const stop = reportHeight((height) => {
      heights.push(height)
      page.root = height + 16
    })
    for (let i = 0; i < 100; i++) resize()
    const settled = heights.length
    for (let i = 0; i < 30; i++) {
      document.body.textContent = `${i}`
      await Promise.resolve()
      resize()
    }
    expect(heights).toHaveLength(settled)
    stop()
  })

  it('follows rows of one height for as long as they are added', async () => {
    const heights: number[] = []
    Object.assign(page, { root: 100, body: 0 })
    const stop = reportHeight((height) => heights.push(height))
    for (let i = 0; i < 40; i++) {
      page.root += 20
      document.body.append(document.createElement('p'))
      await Promise.resolve()
      resize()
    }
    expect(heights.at(-1)).toBe(900)
    stop()
  })

  it.each([
    ['on the body', '<div data-box="360" style="position:absolute"></div>'],
    ["in a library's empty wrapper", '<div><div data-box="360" style="position:absolute"></div></div>'],
  ])('holds a popover placed against the page %s, and lets go once it closes', async (_, popover) => {
    vi.stubGlobal('innerHeight', 150)
    const heights: number[] = []
    Object.assign(page, { root: 60, body: 0 })
    const stop = reportHeight((height) => {
      heights.push(height)
      vi.stubGlobal('innerHeight', Math.max(150, height))
    })
    document.body.innerHTML = popover
    await Promise.resolve()
    resize()
    expect(heights).toEqual([60, 360])
    document.body.innerHTML = ''
    await Promise.resolve()
    expect(heights).toEqual([60, 360, 60])
    stop()
  })

  it.each([
    ['at the bottom of the window', '<div data-box="window" style="position:absolute"></div>'],
    ['fixed to the window', '<div data-box="700" style="position:fixed"></div>'],
    ['in a clipped wrapper', '<div style="overflow-y:hidden"><div data-box="700" style="position:absolute"></div></div>'],
  ])('is not held up by a box %s', async (_, box) => {
    vi.stubGlobal('innerHeight', 150)
    const heights: number[] = []
    Object.assign(page, { root: 600, body: 0 })
    document.body.innerHTML = box
    const stop = reportHeight((height) => {
      heights.push(height)
      vi.stubGlobal('innerHeight', Math.max(150, height))
    })
    page.root = 100
    document.body.append('Less')
    await Promise.resolve()
    expect(heights).toEqual([600, 100])
    stop()
  })

  it('follows a page to its full height once its transition ends, however long it grew', () => {
    const heights: number[] = []
    Object.assign(page, { root: 100, body: 0 })
    const stop = reportHeight((height) => heights.push(height))
    for (let i = 0; i < 40; i++) {
      page.root += 5
      resize()
    }
    document.body.dispatchEvent(new Event('transitionend', { bubbles: true }))
    expect(heights.at(-1)).toBe(300)
    stop()
  })
})

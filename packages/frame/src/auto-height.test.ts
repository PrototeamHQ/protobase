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
      const bottom = box.startsWith('window') ? window.innerHeight + Number(box.slice(6)) : box.startsWith('middle') ? window.innerHeight / 2 + Number(box.slice(6)) : Number(box)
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

  // The host makes the frame as tall as each report, which the page hears as a resize of its window
  const sized = () => {
    vi.stubGlobal('innerHeight', 150)
    const heights: number[] = []
    const stop = reportHeight((height) => heights.push(height))
    const settle = async () => {
      for (let i = 0; i < 40; i++) {
        await Promise.resolve()
        const next = Math.max(150, heights.at(-1)!)
        if (next === window.innerHeight) return
        vi.stubGlobal('innerHeight', next)
        window.dispatchEvent(new Event('resize'))
      }
    }
    return { heights, stop, settle }
  }

  it.each([
    ['parked under the window', 'window48'],
    ['a little below its bottom', 'window20'],
  ])('is not grown again and again by a box %s, while the page redraws', async (_, box) => {
    Object.assign(page, { root: 100, body: 0 })
    document.body.innerHTML = `<p></p><div data-box="${box}" style="position:absolute"></div>`
    const { heights, stop, settle } = sized()
    await settle()
    for (let i = 0; i < 20; i++) {
      document.querySelector('p')!.textContent = `${i}`
      await settle()
    }
    expect(heights.at(-1)).toBe(100)
    expect(heights.length).toBeLessThan(5)
    stop()
  })

  it('follows a popover that grows row by row, as far each time as the window did', async () => {
    Object.assign(page, { root: 60, body: 0 })
    document.body.innerHTML = '<div data-box="190" style="position:absolute"></div>'
    const { heights, stop, settle } = sized()
    await settle()
    for (let bottom = 230; bottom <= 1030; bottom += 40) {
      document.querySelector('div')!.dataset.box = `${bottom}`
      await settle()
    }
    expect(heights.at(-1)).toBe(1030)
    stop()
  })

  it('grows to a dialog centred on the page and taller than its window, and stays while the page redraws', async () => {
    Object.assign(page, { root: 100, body: 0 })
    document.body.innerHTML = '<p></p><div data-box="middle150" style="position:absolute"></div>'
    const { heights, stop, settle } = sized()
    for (let i = 0; i < 20; i++) {
      document.querySelector('p')!.textContent = `${i}`
      await settle()
    }
    expect(heights.at(-1)).toBe(300)
    stop()
  })

  it('holds a popover that grows after the window did and before the page hears of it', async () => {
    Object.assign(page, { root: 60, body: 0 })
    document.body.innerHTML = '<div data-box="160" style="position:absolute"></div>'
    const { heights, stop, settle } = sized()
    vi.stubGlobal('innerHeight', 160)
    document.querySelector('div')!.dataset.box = '420'
    await Promise.resolve()
    window.dispatchEvent(new Event('resize'))
    await settle()
    expect(heights).toEqual([160, 420])
    stop()
  })

  it('holds a sheet parked under the window once it opens, as it hid in between', async () => {
    Object.assign(page, { root: 100, body: 0 })
    document.body.innerHTML = '<div data-box="window48" style="position:absolute"></div>'
    const { heights, stop, settle } = sized()
    await settle()
    expect(heights.at(-1)).toBe(100)
    const sheet = document.querySelector('div')!
    sheet.style.display = 'none'
    await settle()
    Object.assign(sheet.dataset, { box: '560' })
    sheet.style.display = 'block'
    await settle()
    expect(heights.at(-1)).toBe(560)
    stop()
  })

  it('lets go of a popover closed with visibility, and holds it again once it shows', async () => {
    Object.assign(page, { root: 60, body: 0 })
    document.body.innerHTML = '<div data-box="360" style="position:absolute"></div>'
    const { heights, stop, settle } = sized()
    await settle()
    for (const visibility of ['hidden', 'visible']) {
      document.querySelector('div')!.style.visibility = visibility
      await settle()
    }
    expect(heights).toEqual([360, 60, 360])
    stop()
  })

  it('holds a shown popover in a wrapper that hides, and looks at nothing inside one that is not drawn', async () => {
    Object.assign(page, { root: 60, body: 0 })
    document.body.innerHTML = '<div style="visibility:hidden"><div data-box="360" style="position:absolute;visibility:visible"></div></div><div style="display:none"><i></i></div>'
    const styles = vi.spyOn(globalThis, 'getComputedStyle')
    const { heights, stop, settle } = sized()
    await settle()
    expect(heights).toEqual([360])
    expect(styles.mock.calls.some(([element]) => element.localName === 'i')).toBe(false)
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

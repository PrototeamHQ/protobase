// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { reportHeight } from './auto-height'

// jsdom lays nothing out: each element's box is given by its `data-bottom`, its margin by its style
const boxes = () =>
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const bottom = Number(this.getAttribute('data-bottom') ?? 0)
    return { top: 0, bottom, left: 0, right: 10, width: 10, height: bottom, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
  })

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never

describe('the height a frame reports', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('reaches the lowest edge of the content with its margin, below the body when a float or a margin is', async () => {
    boxes()
    document.body.setAttribute('data-bottom', '100')
    document.body.innerHTML = '<p data-bottom="96" style="margin-bottom: 16px">Last</p><div data-bottom="140" style="float: left"></div>'
    const heights: number[] = []
    const stop = reportHeight((height) => heights.push(height))
    expect(heights).toEqual([140])
    // What it holds changes, and the height with it
    document.querySelector('div')!.setAttribute('data-bottom', '20')
    await Promise.resolve()
    expect(heights).toEqual([140, 112])
    stop()
  })
})

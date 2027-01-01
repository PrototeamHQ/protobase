import { expect, it, vi } from 'vitest'
import { watchView } from './watch-view'

it('coalesces resize events and pauses a tile offscreen or in a hidden tab', () => {
  let resize!: () => void
  let visibility!: (entries: { isIntersecting: boolean }[]) => void
  const page = Object.assign(new EventTarget(), { hidden: false })
  const tile = { clientWidth: 120, clientHeight: 90 } as HTMLElement
  const view = vi.fn()
  vi.useFakeTimers()
  vi.stubGlobal('document', page)
  vi.stubGlobal('devicePixelRatio', 3)
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: typeof resize) { resize = callback }
    observe() {}
    disconnect() {}
  })
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: typeof visibility) { visibility = callback }
    observe() {}
    disconnect() {}
  })
  try {
    const stop = watchView({ view }, 'camera', tile)
    visibility([{ isIntersecting: false }, { isIntersecting: true }])
    resize()
    vi.advanceTimersByTime(200)
    page.hidden = true
    page.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(200)
    page.hidden = false
    visibility([{ isIntersecting: false }])
    vi.advanceTimersByTime(200)
    visibility([{ isIntersecting: true }])
    vi.advanceTimersByTime(200)
    visibility([{ isIntersecting: false }])
    stop()
    vi.advanceTimersByTime(200)
    expect(view.mock.calls).toEqual([
      [['camera'], { width: 240, height: 180 }],
      [['camera'], 'hidden'],
      [['camera'], { width: 240, height: 180 }],
    ])
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

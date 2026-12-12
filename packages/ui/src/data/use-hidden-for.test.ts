import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchHidden } from './use-hidden-for'

const page = (state: DocumentVisibilityState) => {
  const target = new EventTarget()
  const source = {
    visibilityState: state,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  }
  const show = (next: DocumentVisibilityState) => {
    source.visibilityState = next
    target.dispatchEvent(new Event('visibilitychange'))
  }
  return { source: source as never, show }
}

describe('watchHidden', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('says away once the page has been hidden for the time, and back as soon as it shows', () => {
    const { source, show } = page('visible')
    const heard: boolean[] = []
    watchHidden(source, 60_000, (away) => heard.push(away))
    show('hidden')
    vi.advanceTimersByTime(59_999)
    expect(heard).toEqual([false])
    vi.advanceTimersByTime(1)
    expect(heard).toEqual([false, true])
    show('visible')
    expect(heard).toEqual([false, true, false])
  })

  it('is not away when the page shows again within the time', () => {
    const { source, show } = page('hidden')
    const heard: boolean[] = []
    watchHidden(source, 60_000, (away) => heard.push(away))
    vi.advanceTimersByTime(30_000)
    show('visible')
    vi.advanceTimersByTime(60_000)
    expect(heard).toEqual([false])
  })

  it('stops listening when it ends', () => {
    const { source, show } = page('visible')
    const heard: boolean[] = []
    const end = watchHidden(source, 1_000, (away) => heard.push(away))
    end()
    show('hidden')
    vi.advanceTimersByTime(5_000)
    expect(heard).toEqual([false])
  })
})

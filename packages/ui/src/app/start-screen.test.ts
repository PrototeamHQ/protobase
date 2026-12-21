import { describe, expect, it, vi } from 'vitest'
import { removeStartScreen, reportOnceStarted, startScreenHandOff, startScreenId } from './start-screen'

describe('the start screen', () => {
  it('hands off, then goes from the page', () => {
    const calls: string[] = []
    const dispatchEvent = vi.fn((event: Event) => calls.push(event.type) > 0)
    const remove = vi.fn(() => calls.push('remove'))
    const getElementById = vi.fn(() => ({ dispatchEvent, remove }) as unknown as HTMLElement)
    removeStartScreen({ getElementById })
    expect(getElementById).toHaveBeenCalledWith(startScreenId)
    expect(calls).toEqual([startScreenHandOff, 'remove'])
  })

  it('leaves a page without one as it is', () => {
    expect(() => removeStartScreen({ getElementById: () => null })).not.toThrow()
  })

  it('holds an error the app starts without until it handed off, and reports it at once on a page without one', () => {
    const reported: string[] = []
    const start = Object.assign(new EventTarget(), { remove: () => reported.push('gone') })
    const page = { getElementById: () => start as unknown as HTMLElement }
    reportOnceStarted(page, 'no module', (error) => reported.push(String(error)))
    expect(reported).toEqual([])
    removeStartScreen(page)
    removeStartScreen(page)
    expect(reported).toEqual(['no module', 'gone', 'gone'])
    reportOnceStarted({ getElementById: () => null }, 'at once', (error) => reported.push(String(error)))
    expect(reported.at(-1)).toBe('at once')
  })
})

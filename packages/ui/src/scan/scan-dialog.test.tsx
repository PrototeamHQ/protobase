// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ScanDialog } from './scan-dialog'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

// What the decoder finds in the next pictures, one list per picture, and nothing after them
let pictures: string[][] = []
vi.mock('./code-reader', () => ({ loadCodeReader: async () => async () => pictures.shift() ?? [] }))

const stopped = vi.fn()
const host = document.createElement('div')
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  vi.useFakeTimers()
  Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 })
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop: stopped }] }) } })
  stopped.mockClear()
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
})

const show = async (several: boolean) => {
  const onCode = vi.fn()
  const onClose = vi.fn()
  await act(async () => root.render(<ScanDialog several={several} onCode={onCode} onClose={onClose} />))
  await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)))
  return { onCode, onClose }
}

it('closes at the first code', async () => {
  pictures = [[], ['5901234123457']]
  const { onCode, onClose } = await show(false)
  expect(onCode.mock.calls).toEqual([['5901234123457']])
  expect(onClose).toHaveBeenCalledOnce()
})

it('stays open for several, and says how many it read', async () => {
  pictures = [['A'], ['A'], ['B'], ['A', 'B']]
  const { onCode, onClose } = await show(true)
  expect(onCode.mock.calls).toEqual([['A'], ['B']])
  expect(onClose).not.toHaveBeenCalled()
  expect(document.querySelector('[role=status]')?.textContent).toBe('2 read: B')
})

it('turns the camera off as it goes', async () => {
  await show(true)
  expect(stopped).not.toHaveBeenCalled()
  await act(async () => root.render(null))
  expect(stopped).toHaveBeenCalledOnce()
})

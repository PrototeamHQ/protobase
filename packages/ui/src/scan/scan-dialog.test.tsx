// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ScanDialog } from './scan-dialog'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

// What the decoder finds in the next pictures, one list per picture, and nothing after them
let pictures: string[][] = []
const load = vi.hoisted(() => vi.fn())
vi.mock('./code-reader', () => ({ loadCodeReader: load }))
const reported = vi.hoisted(() => vi.fn())
vi.mock('../app/error-reporting', () => ({ reportError: reported }))
const size = { width: 640 }

const stopped = vi.fn()
const host = document.createElement('div')
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  vi.useFakeTimers()
  Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 })
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => size.width })
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 480 })
  size.width = 640
  load.mockReset().mockResolvedValue(async () => pictures.shift() ?? [])
  reported.mockClear()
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

it('reads no picture without a size, which a starting camera gives', async () => {
  const read = vi.fn(async () => [])
  load.mockResolvedValue(read)
  size.width = 0
  await show(true)
  expect(read).not.toHaveBeenCalled()
  size.width = 640
  await act(async () => void (await vi.advanceTimersByTimeAsync(500)))
  expect(read).toHaveBeenCalled()
})

it.each([
  ['the reader does not load', () => load.mockRejectedValue(new TypeError('offline'))],
  ['a picture cannot be read', () => load.mockResolvedValue(() => Promise.reject(new Error('odd')))],
])('says so in the dialog, turns the camera off and reports it when %s', async (_, fail) => {
  fail()
  await show(true)
  expect(document.querySelector('[role=alert]')?.textContent).toContain('The scanner stopped working')
  expect(document.querySelector('[role=status]')).toBeNull()
  expect(stopped).toHaveBeenCalledOnce()
  expect(reported).toHaveBeenCalledOnce()
})

it.each([
  ['NotAllowedError', 'Your camera is blocked'],
  ['NotFoundError', 'No camera was found'],
])('says why there is no picture, and not to hold a code before it, on %s', async (name, words) => {
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => Promise.reject(new DOMException('', name)) } })
  await show(true)
  expect(document.querySelector('[role=alert]')?.textContent).toContain(words)
  expect(document.querySelector('[role=status]')).toBeNull()
})

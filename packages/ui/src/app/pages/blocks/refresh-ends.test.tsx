// @vitest-environment jsdom
import { act, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

// What the page's read says of `until`, and what a corner notice around the Refresh hears, both as they come
const page = vi.hoisted(() => ({ until: false, listeners: new Set<() => void>(), heard: [] as unknown[] }))
vi.mock('../use-conditions', () => ({
  useStackConditions: () => [useSyncExternalStore((listen) => (page.listeners.add(listen), () => void page.listeners.delete(listen)), () => page.until)],
}))
vi.mock('../record-scope', async (actual) => ({ ...(await actual<typeof import('../record-scope')>()), useLayoutRecord: () => undefined, useScopeStack: () => [] }))
vi.mock('../../record-page-blocks/record-page-context', () => ({ useRecordPageAround: () => undefined }))
vi.mock('../functions-around', () => ({ useFunctionsAround: () => [{ name: 'billing', called: 'billing', queryKey: ['function', '', 'billing', {}] }] }))
vi.mock('../refresh-status', () => ({ useRefreshStatus: () => status }))
const status = { report: (_: string, state: unknown) => void (state !== undefined && page.heard.push(state)) }

const { RefreshBlock } = await import('./refresh')

const mount = async () => {
  Object.assign(page, { until: false, heard: [] })
  const host = document.createElement('div')
  const drawn: string[] = []
  new MutationObserver(() => drawn.push(host.textContent)).observe(host, { childList: true, subtree: true })
  const root = createRoot(host)
  const node = { type: 'Refresh', props: { every: 1, until: 'active = true', times: 2 }, children: [] }
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <RefreshBlock node={node as never} slots={{ ranOut: 'Ran out' }}>
          {['Reading']}
        </RefreshBlock>
      </QueryClientProvider>,
    ),
  )
  return { host, drawn, unmount: () => act(() => root.unmount()) }
}

describe('a Refresh whose tries run out', () => {
  afterEach(() => void vi.useRealTimers())

  it('never says so when its last read made `until` hold, to the page or a notice around it', async () => {
    vi.useFakeTimers()
    const shown = await mount()
    // Both come in one commit: the read's data, and that the last try answered
    await act(async () => {
      vi.advanceTimersByTime(2000)
      // The last read answered, which settles before the page draws what it says
      for (let turn = 0; turn < 10; turn++) await Promise.resolve()
      page.until = true
      page.listeners.forEach((listen) => listen())
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(shown.drawn.filter((each) => each.includes('Ran out'))).toEqual([])
    expect(page.heard).not.toContain('ranOut')
    expect(page.heard.at(-1)).toBe('held')
    await shown.unmount()
  })

  it('says so when the last read left `until` not holding', async () => {
    vi.useFakeTimers()
    const shown = await mount()
    await act(async () => void (await vi.advanceTimersByTimeAsync(2001)))
    expect(shown.host.textContent).toContain('Ran out')
    expect(page.heard.at(-1)).toBe('ranOut')
    await shown.unmount()
  })
})

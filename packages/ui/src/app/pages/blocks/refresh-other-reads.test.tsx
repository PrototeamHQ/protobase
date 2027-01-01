// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FunctionData, Refresh, Row, Text, type LayoutNode } from '@protobase/layout'
import type { InvokeOptions } from '@protobase/client'
import { ClientProvider } from '../../../data/api-provider'
import { MetaContext } from '../../../data/meta-context'
import { PageStateStores } from '../../state/page-state'
import { RenderNode } from '../render-node'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
// On a clock of the test's own, in short steps, as what a read changes draws at the end of each
const wait = async (ms: number) => {
  for (let passed = 0; passed < ms; passed += 2) await act(() => vi.advanceTimersByTimeAsync(2))
}

const refresh = (until: string) => Refresh({ every: 0.05, until, times: 6, ranOut: Text({ children: 'Ran out' }), children: Text({ children: 'Waiting' }) })
const billing = (inside: LayoutNode | string) => FunctionData({ name: 'billing', function: 'billing', children: inside })
const pro = FunctionData({ name: 'pro', function: 'billing', query: { plan: 'pro' }, children: Text({ children: 'Pro' }) })

// A page waiting for `billing` to be active, which it is from its third read on, beside another read of the same function
const waits = async (tree: LayoutNode, other: (read: number) => Promise<unknown>) => {
  let reads = 0
  let others = 0
  const client = { invoke: async (_: string, options?: InvokeOptions) => (options?.query?.plan ? other(++others) : { active: ++reads > 2 }) } as never
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ClientProvider client={client} resourceClient={() => client}>
          <MetaContext.Provider value={{ resources: {}, views: {}, dialogs: [] } as never}>
            <PageStateStores>
              <RenderNode node={tree} at="" />
            </PageStateStores>
          </MetaContext.Provider>
        </ClientProvider>
      </QueryClientProvider>,
    ),
  )
  await wait(500)
  const text = host.textContent
  await act(() => root.unmount())
  return { reads, ranOut: text.includes('Ran out') }
}

const failing = async (read: number) => {
  if (read > 1) throw new Error('No')
  return {}
}
const slow = async (read: number) => {
  if (read > 1) await pause(120)
  return {}
}

describe('a Refresh beside another read of the function it waits for', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it.each([
    ['answers', async () => ({})],
    ['fails', failing],
    ['is slower than it reads', slow],
  ])('ends on its own answer when the other %s', async (_, other) => {
    expect(await waits(Row({ children: [billing(refresh('@data.billing.active = true')), pro] }) as LayoutNode, other)).toEqual({ reads: 3, ranOut: false })
  })

  it('ends on a read elsewhere on the page by its name when another fails', async () => {
    const around = Refresh({ every: 0.05, until: '@read.billing.value.active = true', times: 6, ranOut: Text({ children: 'Ran out' }), children: [billing('Billing'), pro] })
    expect(await waits(around as LayoutNode, failing)).toEqual({ reads: 3, ranOut: false })
  })
})

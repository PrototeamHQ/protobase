// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ActionModel } from '@protobase/schema'
import { ClientProvider } from '../../data/api-provider'
import { MetaContext } from '../../data/meta-context'
import { keys } from '../../data/query-keys'
import { ToastProvider } from '../../toasts'
import { Router } from '../router'
import { createActionRuns } from '../state/action-runs'
import { StateStoresProvider } from '../state/state-stores'
import { useShellFlow } from './use-shell-action'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
window.matchMedia ??= ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as never

type Read = { answer: () => void; fail: () => void }

// A page's flow of one call, `archive`, which the server answers with `answer`, beside a read the page draws: read at
// once as the page opens, each read after that waits in `reads` to be answered or failed.
const mount = async (answer: () => Promise<unknown>) => {
  const action = { name: 'archive', label: 'Archive', run: { kind: 'flow', steps: [{ call: 'archive' }] } } as unknown as ActionModel
  const reads: Read[] = []
  let opened = false
  const read = () => {
    if (!opened) {
      opened = true
      return Promise.resolve({})
    }
    return new Promise((resolve, reject) => reads.push({ answer: () => resolve({}), fail: () => reject(new Error('No answer')) }))
  }
  const runs = createActionRuns()
  let flow: ReturnType<typeof useShellFlow> | undefined
  const Probe = () => {
    useQuery({ queryKey: keys.record('orders', '1'), queryFn: read })
    flow = useShellFlow(action)
    return null
  }
  const Tree = () => {
    const stores = useMemo(() => ({ action: runs }), [])
    return (
      <StateStoresProvider stores={stores}>
        <Probe />
      </StateStoresProvider>
    )
  }
  const client = { invoke: answer } as never
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ClientProvider client={client} resourceClient={() => client}>
          <MetaContext.Provider value={{ dialogs: [], pages: {}, permissions: {}, resources: {}, views: {} } as never}>
            <Router initialUrl="/">
              <ToastProvider>
                <Tree />
              </ToastProvider>
            </Router>
          </MetaContext.Provider>
        </ClientProvider>
      </QueryClientProvider>,
    ),
  )
  return {
    // Pressed, and its call answered: what is left is the page reading again
    press: () => act(async () => void flow!.run()),
    running: () => flow!.running,
    // What `@action.archive.running` reads
    runRunning: () => runs.get(['archive', 'running']),
    settle: (end: (read: Read) => void) => act(async () => reads.splice(0).forEach(end)),
    waiting: () => reads.length,
    unmount: () => act(async () => root.unmount()),
  }
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('a flow on no record, once its calls answered', () => {
  it.each([
    ['ran', async () => ({})],
    ['failed', async () => Promise.reject(new Error('Refused'))],
  ])('keeps its button held, having %s, until the page read again', async (_, answer) => {
    const page = await mount(answer)
    await page.press()
    expect(page.waiting()).toBe(1)
    expect(page.running()).toBe(true)
    // Its run ended with its calls: a line that follows it shows how it went at once
    expect(page.runRunning()).toBe(false)
    await page.settle((read) => read.answer())
    expect(page.running()).toBe(false)
    await page.unmount()
  })

  it('frees its button when the page fails to read again', async () => {
    const page = await mount(async () => ({}))
    await page.press()
    expect(page.running()).toBe(true)
    await page.settle((read) => read.fail())
    expect(page.running()).toBe(false)
    await page.unmount()
  })
})

// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@protobase/client'
import { f, resource, type ActionModel } from '@protobase/schema'
import { ClientProvider } from '../../data/api-provider'
import { MetaContext } from '../../data/meta-context'
import { ToastProvider } from '../../toasts'
import { Router } from '../router'
import { useShellFlow } from '../shell-slots/use-shell-action'
import { createActionRuns } from '../state/action-runs'
import { StateStoresProvider } from '../state/state-stores'
import { useActionRunner } from './use-run-action'
import { scopeOf } from './use-layout-data'

const reported = vi.hoisted(() => [] as unknown[])
vi.mock('../error-reporting', async (actual) => ({ ...(await actual<object>()), reportError: (error: unknown) => reported.push(error) }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
window.matchMedia ??= ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as never

const orders = resource('orders').table('orders').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id).toModel()
const rows = [1, 2].map((id) => scopeOf(orders, { id, title: `Order ${id}` }))

const problem = (status: number, slug: string, detail: string, extra = {}) => new ApiError({ type: `urn:protobase:problem:${slug}`, title: 'Refused', status, detail, ...extra })
const flowOf = (rest: Partial<ActionModel> = {}, steps: unknown[] = [{ call: 'archive', failed: { text: 'Not archived' } }]) => ({ name: 'archive', label: 'Archive', ...rest, run: { kind: 'flow', steps } }) as unknown as ActionModel

type Runners = { shell: ReturnType<typeof useShellFlow>; record: ReturnType<typeof useActionRunner> }

// The two runners of one flow whose call the server answers with `failure`
const mount = async (action: ActionModel, failure: Error) => {
  const runs = createActionRuns()
  let runners: Runners | undefined
  const Probe = () => {
    runners = { shell: useShellFlow(action), record: useActionRunner('orders', rows[0]) }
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
  const client = { invoke: async () => Promise.reject(failure) } as never
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  const meta = { dialogs: [], pages: {}, permissions: {}, resources: { orders }, views: { orders: { resource: 'orders', actions: [action] } } }
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <ClientProvider client={client} resourceClient={() => client}>
          <MetaContext.Provider value={meta as never}>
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
  return { runs, run: (use: (runners: Runners) => Promise<unknown>) => act(async () => void (await use(runners!).catch(() => undefined))), unmount: () => act(() => root.unmount()) }
}

const ways: Array<[string, (runners: Runners, action: ActionModel) => Promise<unknown>]> = [
  ['on no record', ({ shell }) => shell.run()],
  ['on a record', ({ record }, action) => record.run(action)],
  ['over a selection', ({ record }, action) => record.runEach(action, rows.slice(0, 1))],
]

beforeEach(() => {
  reported.length = 0
  document.body.innerHTML = ''
})

describe("a flow whose failed call ends it in the app's words", () => {
  it.each(ways)("reports the server's failure and reads as it, run %s", async (_, start) => {
    const failure = problem(500, 'server-error', 'The archive is down')
    const action = flowOf({ report: true })
    const { runs, run, unmount } = await mount(action, failure)
    await run((runners) => start(runners, action))
    expect(reported).toEqual([failure])
    expect(runs.get(['archive', 'error'])).toBe('The archive is down')
    await unmount()
  })

  it.each(ways)('reports no refusal it names in except, run %s, but any other', async (_, start) => {
    const action = flowOf({ report: { except: ['still-open'] } })
    for (const [slug, count] of [['still-open', 0], ['locked', 1]] as const) {
      const { run, unmount } = await mount(action, problem(409, slug, 'It still has open orders'))
      await run((runners) => start(runners, action))
      expect(reported).toHaveLength(count)
      await unmount()
    }
  })

  it("says the server's words once run over a selection, for the first of its failures", async () => {
    const action = flowOf()
    const { runs, run, unmount } = await mount(action, problem(409, 'still-open', 'It still has open orders'))
    await run(({ record }) => record.runEach(action, rows))
    expect(runs.get(['archive', 'error'])).toBe('It still has open orders')
    expect(document.body.textContent).not.toContain('The flow ended on a failed call')
    await unmount()
  })
})

describe("a dialog's call that asks the person to confirm it's them", () => {
  const steps = [{ dialog: 'ask' }, { call: 'archive' }]
  const calls = [{ call: 'archive' }]
  const none = { form: {}, data: {} }

  it.each<[string, (runners: Runners, action: ActionModel) => Promise<unknown>]>([
    ['on no record', ({ shell }) => shell.submit(calls, none, true)],
    ['on a record', ({ record }, action) => record.submitFlow(action, calls, none, true)],
  ])('has not failed, run %s, where any other refusal has', async (_, submit) => {
    const action = flowOf({}, steps)
    for (const [refusal, failed] of [[problem(403, 'strong-sign-in-required', 'Confirm it is you', { minutes: 15 }), false], [problem(403, 'forbidden', 'Not yours'), true]] as const) {
      const { runs, run, unmount } = await mount(action, refusal)
      await run((runners) => submit(runners, action))
      expect([runs.get(['archive', 'failed']), runs.get(['archive', 'running'])]).toEqual([failed, false])
      await unmount()
    }
  })
})

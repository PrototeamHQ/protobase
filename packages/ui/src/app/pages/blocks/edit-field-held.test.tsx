// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it } from 'vitest'
import { EditField, type LayoutNode } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { ClientProvider, useClient } from '../../../data/api-provider'
import { MetaContext } from '../../../data/meta-context'
import { keys } from '../../../data/query-keys'
import { ToastProvider } from '../../../toasts'
import { Router } from '../../router'
import { ActionRanContext } from '../action-ran'
import { RecordScope, RootRecordScope } from '../record-scope'
import { scopeOf } from '../use-layout-data'
import { EditFieldBlock } from './edit-field'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
window.matchMedia ??= ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as never

// A go that counts its files still undecided, and its files' verdicts, the last approval asking first
const gos = resource('gos').table('gos').fields({ id: f.integer().readOnly(), undecided: f.integer() }).primaryKey((r) => r.id).toModel()
const goFiles = resource('go_files').table('go_files').fields({ id: f.integer().readOnly(), verdict: f.enum(['approved', 'changes_requested']).optional() }).primaryKey((r) => r.id)
const files = goFiles.toModel()
const filesView = view<typeof goFiles>('go_files')
  .fields((r) => ({ verdict: r.verdict.valueLabels({ approved: 'Approved', changes_requested: 'Changes requested' }).onChange([{ label: 'Approve the last file', root: 'gos', when: "verdict = 'approved' AND @root.undecided = 1", confirm: 'Approving the last file starts the go.' }]) }))
  .toModel()

const node = EditField({ source: 'verdict', control: 'segmented' }) as LayoutNode

type Read = { answer: () => void; fail: () => void }

// The go's page showing one file at a time, the next once a verdict is told, as a `ShownFile` does. The go is read at
// once as the page opens; each read after that waits in `reads` to be answered or failed.
const mount = async () => {
  const server = { undecided: 2 }
  const writes: Array<{ key: unknown; values: unknown }> = []
  const reads: Read[] = []
  let opened = false
  const told: string[] = []
  const go = () => ({ record: { id: 1, undecided: server.undecided } })
  const client = {
    get: () => {
      if (!opened) {
        opened = true
        return Promise.resolve(go())
      }
      return new Promise((resolve, reject) => reads.push({ answer: () => resolve(go()), fail: () => reject(new Error('No answer')) }))
    },
    update: async (_: string, key: unknown, values: Record<string, unknown>) => {
      writes.push({ key, values })
      server.undecided -= 1
      return { record: { id: key, ...values } }
    },
  } as never
  const Page = () => {
    const api = useClient()
    const read = useQuery({ queryKey: keys.record('gos', '1'), queryFn: () => api.get('gos', 1) })
    const [shown, setShown] = useState(1)
    const root = useMemo(() => read.data && scopeOf(gos, read.data.record), [read.data])
    const file = useMemo(() => scopeOf(files, { id: shown, verdict: null }), [shown])
    if (!root) return null
    return (
      <RootRecordScope value={root}>
        <ActionRanContext.Provider
          value={(_, on) => {
            told.push(on!.key)
            setShown(2)
          }}
        >
          <RecordScope value={file}>
            <EditFieldBlock node={node} slots={{}}>
              {[]}
            </EditFieldBlock>
          </RecordScope>
        </ActionRanContext.Provider>
      </RootRecordScope>
    )
  }
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ClientProvider client={client} resourceClient={() => client}>
          <MetaContext.Provider value={{ resources: { gos, go_files: files }, views: { go_files: filesView }, dialogs: [], pages: {}, permissions: {} } as never}>
            <Router initialUrl="/">
              <ToastProvider>
                <Page />
              </ToastProvider>
            </Router>
          </MetaContext.Provider>
        </ClientProvider>
      </QueryClientProvider>,
    ),
  )
  const button = (name: string) => [...host.querySelectorAll('button')].find((entry) => entry.textContent === name)
  // The go's first read draws the page
  while (!button('Approved')) await act(async () => new Promise((resolve) => setTimeout(resolve, 1)))
  const press = (name: string) => act(async () => button(name)!.click())
  return {
    writes,
    reads,
    told,
    press,
    settle: (end: (read: Read) => void) => act(async () => reads.splice(0).forEach(end)),
    held: () => host.querySelector('[aria-busy="true"]') !== null,
    asked: () => document.body.querySelector('[role="dialog"]')?.textContent ?? '',
    unmount: () => act(async () => root.unmount()),
  }
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('an EditField a press changes, while its save and the page reading again run', () => {
  it('is held, and a second press writes nothing', async () => {
    const page = await mount()
    await page.press('Approved')
    expect(page.held()).toBe(true)
    await page.press('Approved')
    await page.press('Changes requested')
    expect(page.writes).toEqual([{ key: 1, values: { verdict: 'approved' } }])
    await page.unmount()
  })

  it('tells of its save once the page read again, so the next change is judged on the page as it is', async () => {
    const page = await mount()
    await page.press('Approved')
    expect(page.told).toEqual([])
    await page.settle((read) => read.answer())
    expect(page.told).toEqual(['1'])
    expect(page.held()).toBe(false)
    // The file shown next is the last undecided one, which the go read again says
    await page.press('Approved')
    expect(page.asked()).toContain('Approving the last file starts the go.')
    expect(page.writes).toHaveLength(1)
    await page.unmount()
  })

  it('is free again when the page fails to read again', async () => {
    const page = await mount()
    await page.press('Approved')
    expect(page.held()).toBe(true)
    await page.settle((read) => read.fail())
    expect(page.held()).toBe(false)
    expect(page.told).toEqual(['1'])
    await page.press('Approved')
    expect(page.writes).toHaveLength(2)
    await page.unmount()
  })

  it('tells nobody once it left the page', async () => {
    const page = await mount()
    await page.press('Approved')
    await page.unmount()
    await page.settle((read) => read.answer())
    expect(page.told).toEqual([])
  })
})

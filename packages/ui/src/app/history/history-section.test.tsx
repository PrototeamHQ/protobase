// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import type { Client, HistoryPage } from '@protobase/client'
import { f, resource } from '@protobase/schema'
import { ApiProvider } from '../../data/api-provider'
import { setAppLocale } from '../../locale/active-locale'
import { HistorySection } from './history-section'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const tickets = resource('tickets')
  .table('tickets')
  .fields({ id: f.integer(), title: f.text(), iban: f.text().optional().sensitive() })
  .primaryKey((r) => r.id)
  .toModel()

const item = { kind: 'history' as const, title: 'Geschiedenis', limit: 2 }

let host: HTMLDivElement | undefined
let root: Root | undefined

const mount = async (history: () => Promise<HistoryPage>) => {
  host = document.createElement('div')
  root = createRoot(host)
  const client = { history } as unknown as Client
  await act(async () =>
    root!.render(
      <ApiProvider client={client}>
        <HistorySection item={item} model={tickets} recordKey="1" etag="v1" />
      </ApiProvider>,
    ),
  )
  return host
}

const settle = async () => {
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0))
  })
}

afterEach(async () => {
  setAppLocale(undefined)
  if (root) await act(async () => root!.unmount())
  root = undefined
  host = undefined
})

describe('HistorySection translations', () => {
  it('shows the load error in the active locale', async () => {
    setAppLocale('nl')
    const el = await mount(() => Promise.reject(new Error('offline')))
    await settle()
    expect(el.textContent).toContain('Kon de geschiedenis niet laden')
    expect(el.textContent).not.toContain('Could not load the history')
  })

  it('shows the empty message in the active locale', async () => {
    setAppLocale('nl')
    const el = await mount(() => Promise.resolve({ items: [], nextPageToken: '' }))
    await settle()
    expect(el.textContent).toContain('Nog geen wijzigingen bewaard.')
    expect(el.textContent).not.toContain('No changes kept yet.')
  })

  it('shows the pagination button and sensitive-field label in the active locale', async () => {
    setAppLocale('nl')
    const el = await mount(() =>
      Promise.resolve({
        items: [
          {
            id: '1',
            at: '2026-10-16T22:05:00.000Z',
            operation: 'update',
            changed: ['iban'],
            before: { id: 1, title: 'Flat tyre' },
            after: { id: 1, title: 'Flat tyre' },
            actor: { id: 'u1', name: 'Ada' },
            databaseRole: 'app',
          },
        ],
        nextPageToken: 'next',
      }),
    )
    await settle()
    const button = el.querySelector('button')
    expect(button?.textContent).toBe('Meer tonen')
    const sensitive = el.querySelector('dd')
    expect(sensitive?.textContent).toBe('gewijzigd')
  })
})

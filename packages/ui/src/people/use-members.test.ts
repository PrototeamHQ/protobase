// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { OrganizationPerson } from '@protobase/client'
import { keys } from '../data/query-keys'
import { usePeopleSearch } from '../mentions/use-people-search'
import { batchPeople } from './batch-people'
import { asksAgainFor, unknownIdRefetchMs, useMembers, withStatuses } from './use-members'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const peoplePage = vi.hoisted(() => vi.fn<(input: { ids?: readonly string[] }) => Promise<{ people: OrganizationPerson[] }>>())
vi.mock('../auth/auth-provider', () => ({
  useOptionalAuth: () => ({ peopleDirectory: true, state: { kind: 'signed-in', user: { id: 'me' } }, session: { organizations: { peoplePage } } }),
}))
vi.mock('../status/use-statuses', () => ({ useStatuses: () => ({ data: undefined }) }))

let root: ReturnType<typeof createRoot> | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  peoplePage.mockReset()
})

const now = 1_000_000_000_000
const loaded = { isSuccess: true, isFetching: false, dataUpdatedAt: now - unknownIdRefetchMs }

it('reads the members again for an unknown id once the list is 10 seconds old', () => {
  expect(asksAgainFor(loaded, now)).toBe(true)
  expect(asksAgainFor({ ...loaded, dataUpdatedAt: now - unknownIdRefetchMs + 1 }, now)).toBe(false)
})

it('does not read them again before they loaded, nor while they are being read', () => {
  expect(asksAgainFor({ ...loaded, isSuccess: false }, now)).toBe(false)
  expect(asksAgainFor({ ...loaded, isFetching: true }, now)).toBe(false)
})

it("gives each member their status, and leaves those without one as they are", () => {
  const ann = { id: 'u1', name: 'Ann' }
  const bo = { id: 'u2', name: 'Bo' }
  const busy = { userId: 'u2', availability: 'busy' as const, text: 'In a meeting', clearsAt: null }
  expect(withStatuses([ann, bo], [busy, { ...busy, userId: 'u3' }])).toEqual([ann, { ...bo, status: busy }])
})

it('omits invalid saved ids without losing the other names in the shared lookup', async () => {
  const client = {}
  const read = vi.fn(async (_client: object, ids: string[]) => ids.map((id) => ({ id })))
  const batch = batchPeople(read, ({ id }) => id)
  await expect(Promise.all([batch(client, 'me', ['', 'u1']), batch(client, 'me', ['u2', 'x'.repeat(201)])]))
    .resolves.toEqual([[{ id: 'u1' }], [{ id: 'u2' }]])
  expect(read.mock.calls).toEqual([[client, ['u1', 'u2']]])
})

it('rejects only callers whose lookup includes an id from a failed chunk', async () => {
  const client = {}
  const error = new Error('Second chunk failed')
  const first = Array.from({ length: 100 }, (_, index) => `u${index}`)
  const read = vi.fn(async (_client: object, ids: string[]) => {
    if (ids.includes('last')) throw error
    return ids.map((id) => ({ id }))
  })
  const batch = batchPeople(read, ({ id }) => id)
  const firstRead = batch(client, 'me', first)
  const lastRead = batch(client, 'me', ['u0', 'last'])
  const otherRead = batch(client, 'me', ['u5'])
  await expect(Promise.allSettled([firstRead, lastRead, otherRead])).resolves.toEqual([
    { status: 'fulfilled', value: first.map((id) => ({ id })) },
    { status: 'rejected', reason: error },
    { status: 'fulfilled', value: [{ id: 'u5' }] },
  ])
})

const memberReader = (id: string, ids?: readonly string[]) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } })
  const element = document.createElement('div')
  const host = createRoot(element)
  root = host
  const Reader = (_props: { drawn: number }) => useMembers(undefined, ids).member(id)?.name ?? 'Unknown'
  let drawn = 0
  const draw = () => act(async () => host.render(createElement(StrictMode, {}, createElement(QueryClientProvider, { client }, createElement(Reader, { drawn: drawn++ })))))
  const shown = (name: string) => vi.waitFor(async () => {
    await act(async () => {})
    expect(element.textContent).toBe(name)
  })
  return { client, draw, shown }
}

it('looks up a name requested during the initial Strict Mode render', async () => {
  peoplePage.mockResolvedValue({ people: [{ id: 'new', name: 'New member' }] })
  const reader = memberReader('new')
  await reader.draw()
  await reader.shown('New member')
  expect(peoplePage.mock.calls).toEqual([[{ ids: ['new'] }]])
})

it('rereads an unresolved id only after ten seconds and shares an in-flight reread', async () => {
  peoplePage.mockResolvedValueOnce({ people: [] })
  let finish: (value: { people: OrganizationPerson[] }) => void = () => {}
  peoplePage.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  const reader = memberReader('new', ['new'])
  const key = [...keys.members('me'), 'ids', ['new']]
  await reader.draw()
  await reader.shown('Unknown')
  await reader.draw()
  expect(peoplePage.mock.calls).toEqual([[{ ids: ['new'] }]])

  await act(async () => {
    reader.client.setQueryData(key, [], { updatedAt: Date.now() - unknownIdRefetchMs })
  })
  await reader.draw()
  await vi.waitFor(() => expect(peoplePage).toHaveBeenCalledTimes(2))
  await reader.draw()
  expect(peoplePage.mock.calls).toEqual([[{ ids: ['new'] }], [{ ids: ['new'] }]])

  await act(async () => finish({ people: [{ id: 'new', name: 'New member' }] }))
  await reader.shown('New member')
})

it('keeps the first page of mention results and retries the failed cursor', async () => {
  const ann = { id: 'ann', name: 'Ann' }
  const bo = { id: 'bo', name: 'Bo' }
  const search = vi.fn()
    .mockResolvedValueOnce({ people: [ann], next: 'ann' })
    .mockRejectedValueOnce(new Error('Could not read the next page'))
    .mockResolvedValueOnce({ people: [bo] })
  let found: ReturnType<typeof usePeopleSearch>
  const Reader = () => {
    found = usePeopleSearch(search, '')
    return null
  }
  const host = createRoot(document.createElement('div'))
  root = host
  await act(async () => host.render(createElement(Reader)))
  const matches = () => found && 'people' in found ? found : undefined
  expect(matches()?.people).toEqual([ann])
  await act(async () => matches()?.more?.())
  expect(matches()?.people).toEqual([ann])
  expect(matches()?.more?.retry).toBe(true)
  await act(async () => matches()?.more?.())
  expect(matches()?.people).toEqual([ann, bo])
  expect(matches()?.more).toBeUndefined()
  expect(search.mock.calls).toEqual([[''], ['', 'ann'], ['', 'ann']])
})

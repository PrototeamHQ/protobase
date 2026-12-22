// Mounts the whole app over a fake API in jsdom, for the tests of a composed page's form as the person uses it
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { createStaticSession, type InvokeOptions } from '@protobase/client'
import { App } from '../app'
import { fakeApi, type FakeApiInput } from './fake-api'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
window.matchMedia ??= ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as never
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } } as never
window.scrollTo = () => {}
;(globalThis as { indexedDB?: unknown }).indexedDB ??= { open: () => ({}) }

const session = createStaticSession('test-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })

export type Invoke = (name: string, options?: InvokeOptions) => Promise<unknown>
type Api = ReturnType<typeof fakeApi>['client']

export const mountApp = async (url: string, input: Partial<FakeApiInput>, invoke: Invoke = async () => ({}), own: (base: Api) => Partial<Api> = () => ({})) => {
  const base = fakeApi({ resources: [], views: [], rows: {}, ...input }).client
  const client = { ...base, invoke, ...own(base) } as Api
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<App client={client} auth={session} initialUrl={url} />))
  // The parts of the app load as they first draw
  await shown(() => document.querySelector('form'))
  return { unmount: () => act(() => root.unmount()) }
}

export const settle = async (rounds = 6) => {
  for (let i = 0; i < rounds; i++) await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
}

/** What `find` gives once the page shows it. */
export const shown = async <T,>(find: () => T | null | undefined) => {
  for (let i = 0; i < 200; i++) {
    const found = find()
    if (found) return found
    await settle(1)
  }
  throw new Error(`The page never showed it: ${document.body.textContent}`)
}

export const texts = () => document.body.textContent ?? ''
export const button = (name: string) => [...document.querySelectorAll('button')].find((each) => each.textContent?.trim() === name)

export const press = async (name: string) => {
  const found = await shown(() => button(name))
  await act(async () => found.click())
  await settle()
}

export const input = (label: string, at = 0) => [...document.querySelectorAll<HTMLInputElement>('input,textarea')].filter((each) => [...(each.labels ?? [])].some((one) => one.textContent?.includes(label)))[at]

export const type = async (label: string, value: string, at = 0) => {
  const found = await shown(() => input(label, at))
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(found, value)
    found.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await settle(2)
}

export const upload = async (label: string, file: File) => {
  const found = await shown(() => input(label))
  await act(async () => {
    Object.defineProperty(found, 'files', { configurable: true, value: [file] })
    found.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await settle()
}

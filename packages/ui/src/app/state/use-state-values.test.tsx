// @vitest-environment jsdom
import { act, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { createStateStore } from './state-store'
import { StateStoresProvider } from './state-stores'
import { useStateValues } from './use-state-values'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Form = { valid: boolean; sending: boolean; errors: Record<string, string> }

const draws: Record<string, number> = {}

// A reader of `paths` that counts its renders and shows what it read
const Reader = ({ id, paths }: { id: string; paths: string[] }) => {
  draws[id] = (draws[id] ?? 0) + 1
  const read = useStateValues(paths)
  return <span data-id={id}>{paths.map((path) => String(read(path))).join(',')}</span>
}

const Tree = ({ store }: { store: ReturnType<typeof createStateStore<Form>> }) => {
  const stores = useMemo(() => ({ form: store }), [store])
  return (
    <StateStoresProvider stores={stores}>
      <Reader id="valid" paths={['@form.valid']} />
      <Reader id="sending" paths={['@form.sending', '@form.errors.email']} />
      <Reader id="none" paths={['@params.app']} />
    </StateStoresProvider>
  )
}

describe('useStateValues', () => {
  it('draws a reader again only when a value it reads changes, once for changes made together', () => {
    const store = createStateStore<Form>({ valid: false, sending: false, errors: {} })
    const element = document.createElement('div')
    const root = createRoot(element)
    act(() => root.render(<Tree store={store} />))
    const text = (id: string) => element.querySelector(`[data-id="${id}"]`)!.textContent
    expect([text('valid'), text('sending')]).toEqual(['false', 'false,undefined'])
    const before = { ...draws }

    // A change of what one reads draws that one alone
    act(() => store.set({ ...store.current(), valid: true }))
    expect(text('valid')).toBe('true')
    expect(draws.valid).toBe(before.valid! + 1)
    expect(draws.sending).toBe(before.sending)
    expect(draws.none).toBe(before.none)

    // Two values one reader reads, changed in the same event, draw it once
    act(() => {
      store.set({ ...store.current(), sending: true })
      store.set({ ...store.current(), errors: { email: 'Not an address' } })
    })
    expect(text('sending')).toBe('true,Not an address')
    expect(draws.sending).toBe(before.sending! + 1)
    expect(draws.valid).toBe(before.valid! + 1)

    // A new state with the same values draws nothing
    act(() => store.set({ ...store.current() }))
    expect(draws.sending).toBe(before.sending! + 1)
    act(() => root.unmount())
  })
})

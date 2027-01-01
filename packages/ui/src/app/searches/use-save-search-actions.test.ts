// @vitest-environment jsdom
import { act, createElement, isValidElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { f, resource } from '@protobase/schema'
import { useSaveSearchActions } from './use-save-search-actions'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const search = vi.hoisted(() => ({ opened: undefined as { filter: string; name: string } | undefined }))
vi.mock('./use-save-search', () => ({
  useSaveSearch: () => ({ mode: 'save', saved: false, ready: true, noun: 'search', naming: { label: 'Name', required: false }, opened: search.opened }),
}))

const model = resource('homes').table('homes').fields({ id: f.integer() }).primaryKey((r) => r.id).toModel()

let shown: ReturnType<typeof useSaveSearchActions>
const List = ({ filter }: { filter: string }) => {
  shown = useSaveSearchActions({ model, view: undefined, search: { resource: 'searches' }, filter, chips: [] })
  return null
}

let root: ReturnType<typeof createRoot> | undefined
const show = (filter: string) => act(() => (root ??= createRoot(document.createElement('div'))).render(createElement(List, { filter })))
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  search.opened = undefined
})

// The dialogs the hook gives, not drawn: an opened search's are in a fragment
const asks = () => {
  const { dialogs } = shown
  if (!isValidElement<{ children?: unknown }>(dialogs)) return false
  return Array.isArray(dialogs.props.children) ? dialogs.props.children.some(isValidElement) : true
}

describe('useSaveSearchActions', () => {
  it.each([
    ['naming a new search', undefined],
    ['updating the opened search', { filter: 'rent > 1', name: 'Cheap' }],
  ])('drops a dialog for %s when the filter changes, and does not ask again on the way back', (_, opened) => {
    search.opened = opened
    show('a')
    expect(asks()).toBe(false)
    act(() => shown.actions[0]!.onRun!())
    expect(asks()).toBe(true)
    show('b')
    expect(asks()).toBe(false)
    show('a')
    expect(asks()).toBe(false)
  })
})

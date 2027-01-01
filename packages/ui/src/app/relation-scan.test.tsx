// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Client } from '@protobase/client'
import { f, resource, view } from '@protobase/schema'
import { ApiProvider } from '../data/api-provider'
import { RelationScan } from './relation-scan'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

// The camera and the picker stand aside: `scan` is a code read, `pick` a choice by hand
let scan: (code: string) => void
let pick: (key: string, label: string) => void
vi.mock('../scan/scan-button', () => ({ ScanButton: ({ onCode }: { onCode: typeof scan }) => ((scan = onCode), null) }))
vi.mock('./relation-picker', () => ({ RelationPicker: ({ onChange }: { onChange: typeof pick }) => ((pick = onChange), null) }))

const parts = resource('parts').table('parts').fields({ id: f.integer(), name: f.text(), code: f.text().filterable(), active: f.boolean().filterable() }).primaryKey((r) => r.id)
const partsView = view<typeof parts>('parts').title((r) => r.name).names({ singular: 'Part', plural: 'Parts' }).toModel()

type Answer = { promise: Promise<unknown>; resolve: (page: { items: unknown[] }) => void; reject: (error: Error) => void }
const pending = () => {
  const made = {} as Answer
  made.promise = new Promise((resolve, reject) => Object.assign(made, { resolve, reject }))
  return made
}
let answer: Answer
const list = vi.fn()
const onChange = vi.fn()
const host = document.createElement('div')
let root: ReturnType<typeof createRoot>

beforeEach(async () => {
  answer = pending()
  list.mockReset().mockImplementation(() => answer.promise)
  onChange.mockClear()
  root = createRoot(host)
  await act(async () =>
    root.render(
      <ApiProvider client={{ list } as unknown as Client}>
        <RelationScan by="code" target={parts.toModel()} view={partsView} value="" choices={{ filter: 'active = true' }} onChange={onChange} />
      </ApiProvider>,
    ),
  )
})
afterEach(() => act(async () => root.unmount()))

const settle = (step: () => void) => act(async () => step())
// The lookup's answer draws some turns later, so what it shows is waited for
const shows = (check: () => void) => vi.waitFor(() => act(async () => check()))
const found = async (...names: string[]) => {
  await vi.waitFor(() => expect(list).toHaveBeenCalled())
  await settle(() => answer.resolve({ items: names.map((name, index) => ({ id: index + 1, name })) }))
}
// For what must not happen: long enough for a wrong change to show
const later = () => act(async () => void (await new Promise((done) => setTimeout(done, 100))))
const problem = () => host.querySelector('[role=alert]')?.textContent

it('picks the one record the picker offers that has the code', async () => {
  await settle(() => scan('BV-15'))
  await found('Ball valve')
  expect(list).toHaveBeenCalledWith('parts', expect.objectContaining({ filter: '(active = true) AND (in(code, "BV-15"))' }))
  await shows(() => expect(onChange.mock.calls).toEqual([['1', 'Ball valve']]))
  expect(problem()).toBeUndefined()
})

it('says when none or several have it, until a choice by hand', async () => {
  await settle(() => scan('BV-15'))
  await found()
  await shows(() => expect(problem()).toBe('No part has the code BV-15.'))
  answer = pending()
  await settle(() => scan('BV-20'))
  await found('Ball valve', 'Gate valve')
  await shows(() => expect(problem()).toBe('Several parts have the code BV-20. Pick one from the list.'))
  expect(onChange).not.toHaveBeenCalled()
  await settle(() => pick('2', 'Gate valve'))
  await shows(() => expect(problem()).toBeUndefined())
})

it('says when the code could not be looked up', async () => {
  await settle(() => scan('BV-15'))
  await vi.waitFor(() => expect(list).toHaveBeenCalled())
  await settle(() => answer.reject(new Error('offline')))
  await shows(() => expect(problem()).toContain('Could not look up the code BV-15.'))
})

it('leaves a choice made by hand while the scan was looked up', async () => {
  await settle(() => scan('BV-15'))
  await settle(() => pick('2', 'Gate valve'))
  await found('Ball valve')
  await later()
  expect(onChange.mock.calls).toEqual([['2', 'Gate valve']])
})

it('changes nothing once the form is gone', async () => {
  await settle(() => scan('BV-15'))
  await act(async () => root.render(null))
  await found('Ball valve')
  await later()
  expect(onChange).not.toHaveBeenCalled()
})

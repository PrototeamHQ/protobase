// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { createStaticSession } from '@protobase/client'
import { FunctionData, Refresh, Text } from '@protobase/layout'
import { f, resource, view, type BlockElementModel } from '@protobase/schema'
import '../../record-page'
import { App } from '../../app'
import { fakeApi } from '../../testing/fake-api'
import { shown, texts, type } from '../../testing/app-harness'

const session = createStaticSession('test-token', { id: 'ana', email: 'ana@lab.example', name: 'Ana', role: 'admin' })
const deploys = resource('deploys').table('deploys').fields({ id: f.integer().readOnly(), name: f.text(), status: f.text() }).primaryKey((r) => r.id)
const model = deploys.toModel()

// A deploy's page that waits for its job, done from the fifth read on, and for the record to be building
const refresh = Refresh({ every: 0.05, until: "@data.job.done = true AND status = 'building'", times: 7, ranOut: Text({ children: 'Ran out' }), children: Text({ children: 'Waiting' }) })
const tree = FunctionData({ name: 'job', function: 'job', children: refresh }) as unknown as BlockElementModel
const views = [{ ...view<typeof deploys>('deploys').title((r) => r.name).toModel(model), layout: [{ kind: 'section' as const, title: 'Deploy', fields: ['name', 'status'] }, { kind: 'blocks' as const, tree }] }]

const open = async () => {
  document.body.innerHTML = ''
  let reads = 0
  const base = fakeApi({ resources: [model], views, rows: { deploys: [{ id: 1, name: 'First', status: 'building' }] } }).client
  const client = { ...base, invoke: async () => ({ done: ++reads > 4 }) } as unknown as typeof base
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<App client={client} auth={session} initialUrl="/deploys/1" />))
  await shown(() => (texts().includes('Waiting') ? true : undefined))
  return { unmount: () => act(() => root.unmount()), reads: () => reads }
}

const passes = async (ms: number) => {
  for (const end = Date.now() + ms; Date.now() < end; ) await act(async () => new Promise((resolve) => setTimeout(resolve, 2)))
}

describe("a Refresh on a record's page that waits for a function and the record", () => {
  it.each([true, false])('ends once the function says so, with unsaved changes on the form: %s', async (changed) => {
    const { unmount, reads } = await open()
    if (changed) await type('Name', 'First changed')
    await passes(600)
    expect(texts()).not.toContain('Ran out')
    const ended = reads()
    await passes(200)
    expect(reads()).toBe(ended)
    expect(ended).toBeLessThan(7)
    await unmount()
  })
})

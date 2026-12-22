// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Form, Input } from '@protobase/layout'
import type { BlockElementModel, LayoutItemModel } from '@protobase/schema'
// Loaded before the test mounts it, as the app loads it when a record first opens
import '../record-page'
import { mountApp, settle } from '../testing/app-harness'
import { objectiveResources, objectiveRows, objectiveViews } from '../testing/objectives-domain'

const note: Extract<LayoutItemModel, { kind: 'blocks' }> = { kind: 'blocks', tree: Form({ submit: 'Add', call: 'add-note', children: Input({ name: 'note', label: 'Note' }) }) as unknown as BlockElementModel }
const section: Extract<LayoutItemModel, { kind: 'section' }> = { kind: 'section', title: 'Objective', fields: ['title'] }

// The place each form of the record's page looks for what it kept
const placesOf = async (layout: LayoutItemModel[]) => {
  const asked = vi.spyOn(Storage.prototype, 'getItem')
  const views = objectiveViews.map((view) => (view.resource === 'objectives' ? { ...view, layout, recordMode: 'read' as const } : view))
  const app = await mountApp('/objectives/1', { resources: objectiveResources, views, rows: objectiveRows })
  await settle()
  const forms = document.querySelectorAll('form').length
  const places = new Set(asked.mock.calls.map(([key]) => key).filter((key) => key.startsWith('protobase:form-answers:')))
  asked.mockRestore()
  await app.unmount()
  return { forms, places: places.size }
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('the same form in several block sections of a record page', () => {
  it.each<[string, LayoutItemModel[]]>([
    ['one after another', [section, note, note]],
    ['before, in and after the tabs', [note, { kind: 'tab', title: 'before', items: [note] }, note]],
  ])('keeps its answers at a place of its own each, %s', async (_, layout) => {
    const { forms, places } = await placesOf(layout)
    expect(forms).toBeGreaterThan(1)
    expect(places).toBe(forms)
  })
})

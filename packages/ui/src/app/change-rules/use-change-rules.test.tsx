// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import { MetaContext } from '../../data/meta-context'
import { FieldEditor } from '../field-editor'
import { ChangeHostProvider } from './change-host'
import { useChangeRules } from './use-change-rules'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
window.matchMedia ??= ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as never

const goFiles = resource('go_files').table('go_files').fields({ id: f.integer().readOnly(), verdict: f.enum(['approved', 'changes_requested']).optional(), verdict_note: f.text().optional() }).primaryKey((r) => r.id)
const files = goFiles.toModel()
const filesView = view<typeof goFiles>('go_files')
  .fields((r) => ({ verdict: r.verdict.onChange([{ label: 'Request changes', when: "verdict = 'changes_requested'", fields: ['verdict_note'] }]), verdict_note: r.verdict_note.label('What should change?') }))
  .toModel()

// A file's verdict with its change rules, on the file `shown`, as one editor a `ShownFile` reuses for each file
const mount = async () => {
  const writes: Array<{ on: number; drafts: unknown }> = []
  const state = { held: false }
  let change: (next: unknown) => void = () => {}
  const Verdict = () => {
    const rules = useChangeRules({ field: files.fields.verdict!, hints: filesView.fields.verdict!, onChange: () => {}, editor: FieldEditor, hintsOf: (name) => filesView.fields[name] })
    change = rules.onChange
    return rules.dialog
  }
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  const show = (shown: number) =>
    act(async () =>
      root.render(
        <MetaContext.Provider value={{ resources: { go_files: files }, views: { go_files: filesView }, dialogs: [] } as never}>
          <ChangeHostProvider value={{ model: files, record: { id: shown, verdict: null, verdict_note: null }, held: () => state.held, write: (drafts) => void writes.push({ on: shown, drafts }) }}>
            <Verdict />
          </ChangeHostProvider>
        </MetaContext.Provider>,
      ),
    )
  await show(1)
  const dialog = () => document.body.querySelector('[role="dialog"]')
  return {
    writes,
    state,
    show,
    change: (next: unknown) => act(async () => change(next)),
    asked: () => dialog() !== null,
    submit: () => act(async () => [...dialog()!.querySelectorAll('button')].find((button) => button.textContent === 'Request changes')!.click()),
    unmount: () => act(async () => root.unmount()),
  }
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe("a change rule's dialog", () => {
  it('writes to the record it was opened on', async () => {
    const page = await mount()
    await page.change('changes_requested')
    await page.submit()
    expect(page.writes).toEqual([{ on: 1, drafts: { verdict: 'changes_requested', verdict_note: '' } }])
    await page.unmount()
  })

  it('closes unanswered once another record is edited in its place, and stays closed back on its own', async () => {
    const page = await mount()
    await page.change('changes_requested')
    expect(page.asked()).toBe(true)
    await page.show(2)
    expect(page.asked()).toBe(false)
    await page.show(1)
    expect(page.asked()).toBe(false)
    expect(page.writes).toEqual([])
    await page.unmount()
  })

  it('does not open while the record is held by the change before', async () => {
    const page = await mount()
    page.state.held = true
    await page.change('changes_requested')
    expect(page.asked()).toBe(false)
    page.state.held = false
    await page.change('changes_requested')
    expect(page.asked()).toBe(true)
    await page.unmount()
  })
})

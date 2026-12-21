import { describe, expect, it } from 'vitest'
import { Action, Card, Field, Page } from './blocks'
import { Text } from './elements'
import { FocusActions, FocusNotice, FocusPage, FocusPanel, FocusSlot } from './focus'
import { InPlaceForm } from './in-place-form'
import { pruneRecordBlocks, recordBlocksFindings } from './record-blocks'
import { SearchPicker } from './search-picker'
import { field, model } from './testing/models'
import { renderText } from './text/render-text'
import { structureProblems } from './check-structure'

// A go waiting on someone, reviewed on its focus page: its files picked in a panel, its decision drawn from its view's
// declared actions, and a note made beside it

const models = {
  gos: model('gos', [field('id', 'integer', { readOnly: true }), field('item', 'text'), field('state', 'enum', { enumValues: ['waiting', 'met'] }), field('reason', 'text')]),
  go_files: model('go_files', [field('id', 'integer', { readOnly: true }), field('go_id', 'integer'), field('name', 'text'), field('verdict', 'text')]),
  go_notes: model('go_notes', [field('id', 'integer', { readOnly: true }), field('go_id', 'integer'), field('body', 'text')]),
}

const input = { models, actions: (resource: string) => new Set(resource === 'gos' ? ['approve', 'request_changes'] : []) }
const focusFindings = (tree: Parameters<typeof recordBlocksFindings>[0]) => recordBlocksFindings(tree, 'gos', input, { focus: true })

const files = SearchPicker({ resource: 'go_files', filter: 'go_id = {{@root.id}}', sort: ['id'], label: 'name', detail: 'verdict', to: { kind: 'record', resource: 'go_files', key: '{{id}}' } })

const review = FocusPage({
  label: '{{item}}',
  children: [
    FocusActions({ names: ['request_changes', 'approve'] }),
    FocusNotice({ level: 'info', actions: Action({ name: 'approve' }), children: 'Approved, nothing else to do.' }),
    Field({ source: 'reason' }),
    FocusPanel({ name: 'files', title: 'Files', opener: 'mode', children: files }),
    FocusPanel({ name: 'note', title: 'Add a note', opener: 'secondary', children: InPlaceForm({ resource: 'go_notes', submit: 'Add note', fields: ['body'], values: { go_id: '{{id}}' } }) }),
    FocusSlot({ zone: 'state', children: Text({ children: 'Waiting on you' }) }),
  ],
})

describe('focus trees', () => {
  it('fills a focus page from blocks inside its record, naming only declared actions', () => {
    expect(focusFindings(review)).toEqual({ problems: [], warnings: [] })
  })

  it('is rooted in its one FocusPage, and its parts sit only in one', () => {
    expect(focusFindings(Card({ children: Field({ source: 'reason' }) })).problems).toEqual(['the root element is <Card>, it must be <FocusPage>'])
    expect(focusFindings(FocusPage({ children: FocusPage({}) })).problems).toEqual([expect.stringContaining('<FocusPage> is only allowed as the root of a focus tree')])
    // A record page's blocks and a composed page draw no focus page, so they take none of its parts
    expect(recordBlocksFindings(Card({ children: FocusSlot({ zone: 'primary', children: 'x' }) }), 'gos', input).problems).toEqual([expect.stringContaining('<FocusSlot> fills a focus page')])
    expect(structureProblems(Page({ title: 'x', children: FocusPanel({ name: 'a', title: 'A' }) }))).toEqual([expect.stringContaining('<FocusPanel> fills a focus page')])
    expect(recordBlocksFindings(FocusPage({}), 'gos', input).problems).toEqual([expect.stringContaining('<FocusPage> is only allowed as the root of a focus tree')])
  })

  it("refuses an action the view does not declare, a zone that is none, and a picker's field or link its records lack", () => {
    expect(focusFindings(FocusPage({ children: FocusActions({ names: ['approve', 'launch'] }) })).problems).toEqual([`<FocusPage> › <FocusActions>: no action "launch" on gos; declare it with view('gos').actions(...)`])
    expect(focusFindings(FocusPage({ children: FocusSlot({ zone: 'top' as 'mode', children: 'x' }) })).problems).toEqual([expect.stringContaining('"zone" must be mode, controls, state, secondary, primary')])
    const picker = (props: Partial<Parameters<typeof SearchPicker>[0]>) => FocusPage({ children: SearchPicker({ resource: 'go_files', label: 'name', ...props }) })
    expect(focusFindings(picker({ label: 'title' })).problems).toEqual([expect.stringContaining('label: "title" is no field of go_files')])
    expect(focusFindings(picker({ to: { kind: 'record', resource: 'go_files', key: '{{nope}}' } })).problems).toEqual([expect.stringContaining('"{{nope}}"')])
  })

  it("plans the picker's records in one read, with each name, detail and the fields its link reads", () => {
    const { reads } = pruneRecordBlocks(review, 'gos', { models, permissions: { go_notes: { create: true, update: false } }, actions: input.actions })!
    expect(reads.reads.map((read) => [read.resource, read.filter, [...(read.fields ?? [])].sort()])).toEqual([['go_files', 'go_id = {{@root.id}}', ['id', 'name', 'verdict']]])
  })

  it('leaves out for a caller the actions they may not use, a form they may not fill and a detail they may not read', () => {
    const access = { models: { ...models, go_files: { ...models.go_files, fields: { id: models.go_files.fields.id!, go_id: models.go_files.fields.go_id!, name: models.go_files.fields.name! } } }, permissions: {}, actions: () => new Set(['approve']) }
    const { tree } = pruneRecordBlocks(review, 'gos', access)!
    const json = JSON.stringify(tree)
    expect(json).toContain('"names":["approve"]')
    expect(json).not.toContain('InPlaceForm')
    expect(json).toContain('"SearchPicker"')
    expect(json).not.toContain('"detail"')
  })

  it('reads as its label, its notice as a quote and each panel as a section with the records picked from', () => {
    const records = () => [{ id: 1, name: 'plan.md', verdict: 'approved' }, { id: 2, name: 'preview.html', verdict: null }]
    const text = renderText(review, { record: { id: 7, item: 'Ship it', reason: 'Lands the change' }, records, models })
    expect(text).toContain('# Ship it')
    expect(text).toContain('> Approved, nothing else to do. approve')
    expect(text).toContain('## Files\n\n- [plan.md](/go_files/1): approved\n- [preview.html](/go_files/2): —')
    expect(text).toContain('## Add a note\n\nAdd note')
  })
})

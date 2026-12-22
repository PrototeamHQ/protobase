import { describe, expect, it } from 'vitest'
import { Action, Field } from './blocks'
import { FocusPage, FocusSlot } from './focus'
import { RelatedList } from './list-blocks'
import { pruneRecordBlocks, recordBlocksFindings } from './record-blocks'
import { ShownFile } from './shown-file'
import { compileReadPlan } from './compile-read-plan'
import { field, model } from './testing/models'
import { renderText } from './text/render-text'

// A go reviewed file by file: the files it waits on, one at a time, each with its own verdict in the bar

const models = {
  gos: model('gos', [field('id', 'integer', { readOnly: true }), field('item', 'text')]),
  go_files: model('go_files', [field('id', 'integer', { readOnly: true }), field('go_id', 'integer'), field('task_id', 'relation', { relation: { resource: 'gos', field: 'id' } } as never), field('owner_id', 'relation', { filterable: false, relation: { resource: 'gos', field: 'id' } } as never), field('file', 'file'), field('title', 'text'), field('verdict', 'text', { nullable: true }), field('size', 'integer')]),
}

const input = { models, actions: (resource: string) => new Set(resource === 'go_files' ? ['approve_file'] : []) }
const findings = (shown: ReturnType<typeof ShownFile>) => recordBlocksFindings(FocusPage({ children: RelatedList({ reference: 'go_files', target: 'go_id', sort: ['id asc'], children: shown }) }), 'gos', input, { focus: true })

const shown = ShownFile({ source: 'file', detail: 'verdict', next: 'isNull(verdict)', children: [FocusSlot({ zone: 'primary', children: Action({ name: 'approve_file' }) }), Field({ source: 'title' })] })
const review = FocusPage({ label: '{{item}}', children: RelatedList({ reference: 'go_files', target: 'go_id', sort: ['id asc'], children: shown }) })

describe('ShownFile', () => {
  it('shows a record of the list around it, its children in that record and its actions on it', () => {
    expect(findings(shown)).toEqual({ problems: [], warnings: [] })
  })

  it('refuses a place outside a list, a source that is no file, and fields or a next the records lack', () => {
    expect(recordBlocksFindings(FocusPage({ children: ShownFile({ source: 'file' }) }), 'gos', input, { focus: true }).problems).toEqual(['<FocusPage> › <ShownFile source="file">: shows a record of the list around it: put it inside a RelatedList or LinkedRecords'])
    expect(findings(ShownFile({ source: 'title', label: 'nope', next: 'isNull(missing)' })).problems.map((problem) => problem.replace(/^.*: (?=source|label|next)/, ''))).toEqual([
      'source: "title" is text, not a file field',
      'label: "nope" is no field of go_files',
      'next: "missing" is no field of go_files',
    ])
  })

  it('reads its file, its detail and what next compares with the list, beside what its children read', () => {
    const read = FocusPage({ children: RelatedList({ reference: 'go_files', target: 'go_id', children: ShownFile({ source: 'file', detail: 'verdict', next: 'isNull(verdict)', children: Field({ source: 'title' }) }) }) })
    const { reads } = pruneRecordBlocks(read, 'gos', { models, permissions: {}, actions: input.actions })!
    expect(reads.reads.map((read) => [read.resource, [...(read.fields ?? [])].sort()])).toEqual([['go_files', ['file', 'id', 'title', 'verdict']]])
  })

  it('is left out for a caller who cannot read its file, and drops a detail or next they cannot read', () => {
    const without = (...names: string[]) => ({ ...models, go_files: { ...models.go_files, fields: Object.fromEntries(Object.entries(models.go_files.fields).filter(([name]) => !names.includes(name))) } })
    const pruned = (hidden: string[]) => JSON.stringify(pruneRecordBlocks(review, 'gos', { models: without(...hidden), permissions: {}, actions: input.actions })?.tree)
    expect(pruned(['verdict'])).toContain('"ShownFile"')
    expect(pruned(['verdict'])).not.toMatch(/"detail"|"next"/)
    expect(pruned(['file'])).not.toContain('"ShownFile"')
  })

  it('reads in the text form as each file with its detail, over what its children read in it', () => {
    const records = () => [
      { id: 1, file: { name: 'plan.md' }, title: 'The plan', verdict: 'approved' },
      { id: 2, file: { name: 'preview.html' }, title: 'The preview', verdict: null },
    ]
    const text = renderText(review, { record: { id: 7, item: 'Ship it' }, records, models })
    expect(text).toContain('plan.md: approved')
    expect(text).toContain('The plan')
    expect(text).toContain('preview.html\n')
    expect(text).toContain('The preview')
  })

  it("reads the relations its siblings are found by, and takes only filterable relations", () => {
    expect(findings(ShownFile({ source: 'file', siblings: ['task_id'] })).problems).toEqual([])
    expect(findings(ShownFile({ source: 'file', siblings: ['title', 'owner_id', 'nope'] })).problems.join('\n')).toMatch(/siblings: "title" is text, not a relation[\s\S]*siblings: "owner_id" is not filterable[\s\S]*siblings: "nope" is no field of go_files/)
    const plan = compileReadPlan(FocusPage({ children: RelatedList({ reference: 'go_files', target: 'go_id', sort: ['id asc'], children: ShownFile({ source: 'file', siblings: ['task_id'] }) }) }), { models, root: 'gos' }).plan
    expect(plan.reads.flatMap((read) => read.fields ?? [])).toContain('task_id')
  })
})

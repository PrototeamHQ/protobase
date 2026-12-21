import { describe, expect, it } from 'vitest'
import { Field, Page } from '../blocks'
import { customElement as component } from '../testing/custom-element'
import { Text } from '../elements'
import { FieldItems, RecordRepeater, LinkedRecord, RelatedList } from '../list-blocks'
import type { LayoutNode } from '../node'
import { renderText } from './render-text'
import { DataColumn, DataTable } from '../data-table'

// A task's claims, each with its steps, as the caller read them
const task = { id: 7, title: 'Ship it', labels: ['urgent', 'small'], checks: [{ name: 'lint' }, { name: 'types' }] }
const claims = [{ id: 1, worker: 'Ann' }, { id: 2, worker: 'Bo' }]
const steps: Record<number, Array<{ name: string }>> = { 1: [{ name: 'plan' }, { name: 'build' }], 2: [] }

const records = (node: LayoutNode, record: Record<string, unknown> | undefined) => {
  if (node.props.reference === 'task_claims') return claims
  if (node.props.reference === 'claim_steps') return steps[record?.id as number]
  if (node.props.reference === 'workers') return [{ id: 3, name: 'Ann' }]
}

const nestedList = RelatedList({
  reference: 'task_claims',
  target: 'task_id',
  children: RecordRepeater({
    children: [
      Field({ source: 'worker' }),
      RelatedList({ reference: 'claim_steps', target: 'claim_id', empty: 'No steps yet', children: RecordRepeater({ children: Field({ source: 'name', label: false }) }) }),
    ],
  }),
})

describe('text forms of lists', () => {
  it('reads a two-level nested list once per record, an empty one as its empty text', () => {
    expect(renderText(Page({ title: 'Ship it', children: nestedList }), { record: task, records })).toBe('# Ship it\n\n**worker**: Ann\n\nplan\n\nbuild\n\n**worker**: Bo\n\nNo steps yet')
  })

  it('reads a custom component’s fallback in the list around it', () => {
    const ClaimBoard = component('ClaimBoard', { fallback: RecordRepeater({ children: Field({ source: 'status', label: false }) }) })
    const board = RelatedList({ reference: 'task_claims', target: 'task_id', children: ClaimBoard({}) })
    const statuses = () => [{ id: 1, status: 'open' }, { id: 2, status: 'done' }]
    expect(renderText(board, { record: task, records: statuses })).toBe('open\n\ndone')
  })

  it('links to the related records while the text does not have them', () => {
    expect(renderText(nestedList, { record: task })).toBe('[task\\_claims](/task_claims?filter=task_id+%3D+7)')
    expect(renderText(RelatedList({ reference: 'task_claims', target: 'task_id', sort: ['id desc'] }))).toBe('[task\\_claims](/task_claims?order_by=id+desc)')
  })

  it('reads a DataTable as a Markdown table of its columns, a row for each item', () => {
    const table = FieldItems({ source: 'checks', children: DataTable({ children: [DataColumn({ label: 'Check', children: Field({ source: 'name', label: false }) }), DataColumn({ label: 'Took | s', children: [Field({ source: 'took', label: false }), ' s'] })] }) })
    expect(renderText(table, { record: { ...task, checks: [{ name: 'lint', took: 3 }, { name: 'a|b', took: 5 }] } })).toBe('| Check | Took \\| s |\n| --- | --- |\n| lint | 3 s |\n| a\\|b | 5 s |')
  })

  it('reads a FieldItems’s text items as this, and its object items by key', () => {
    expect(renderText(FieldItems({ source: 'labels', children: RecordRepeater({ children: Field({ source: 'this', label: false }) }) }), { record: task })).toBe('urgent\n\nsmall')
    expect(renderText(FieldItems({ source: 'checks', children: RecordRepeater({ children: Field({ source: 'name', label: false }) }) }), { record: task })).toBe('lint\n\ntypes')
  })

  it('reads a LinkedRecord as a link to its record, its children in that record', () => {
    const claim = { id: 1, worker_id: 3 }
    expect(renderText(LinkedRecord({ source: 'worker_id', reference: 'workers' }), { record: claim })).toBe('[3](/workers/3)')
    expect(renderText(LinkedRecord({ source: 'worker_id', reference: 'workers', children: Text({ children: 'By' }) }), { record: claim })).toBe('[By](/workers/3)')
    expect(renderText(LinkedRecord({ source: 'worker_id', reference: 'workers', link: false, children: Field({ source: 'name', label: false }) }), { record: claim, records })).toBe('Ann')
    expect(renderText(LinkedRecord({ source: 'worker_id', reference: 'workers', empty: 'Nobody' }), { record: { id: 2 } })).toBe('Nobody')
  })
})

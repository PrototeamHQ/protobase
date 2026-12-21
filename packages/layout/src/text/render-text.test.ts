import { describe, expect, it } from 'vitest'
import { Action, Card, Field, Grid, Link, Page, Progress, RecordCard, Show, Stat } from '../blocks'
import { customElement as component } from '../testing/custom-element'
import { Box, Column, Row, Text } from '../elements'
import { RecordRepeater, RelatedList } from '../list-blocks'
import { blocks } from './markdown'
import { renderText } from './render-text'
import { textForms } from './forms'
import { childrenText, type TextForm } from './text-form'

const record = { title: 'Fix the roof', status: 'in_progress', seats: 3, plan: { seats: 10 } }
const fields = { status: { label: 'Status', valueLabels: { in_progress: 'In progress' } } }

describe('renderText', () => {
  it("fills a text child's {{path}}s from the record around the tree, as a prop's, and escapes the value", () => {
    expect(renderText(Text({ children: ['Hi {{name}}, ', '*left*'] }), { record: { name: 'Sam_1' } })).toBe('Hi Sam\\_1, \\*left\\*')
    expect(renderText(Text({ children: 'Hi {{name}}' }))).toBe('Hi')
  })

  it('renders each child of a container as its own text, in order', () => {
    const section = Box({ children: [Text({ as: 'h2', children: 'Roof' }), Field({ source: 'title', label: 'Title' }), Field({ source: 'seats', label: 'Seats' }), Field({ source: 'status', format: 'badge' })] })
    expect(renderText(section, { record, fields })).toBe('## Roof\n\n**Title**: Fix the roof\n\n**Seats**: 3\n\n**Status**: In progress')
  })

  it('renders nested containers as their children flattened', () => {
    const parts = [Text({ children: 'One' }), Text({ children: 'Two' }), Text({ children: 'Three' })]
    const nested = Grid({ children: [Row({ children: [parts[0]!, Column({ children: [parts[1]!] })] }), Box({ children: [parts[2]!] })] })
    expect(renderText(nested)).toBe(renderText(Box({ children: parts })))
  })

  it('reads an enum value as its label, not its raw value', () => {
    expect(renderText(Field({ source: 'status', label: false }), { record, fields })).toBe('In progress')
  })

  it('runs text and links on in one line, as one part', () => {
    const line = Text({ children: ['See ', Link({ href: 'https://example.com/a b', children: 'the guide' }), ' first.'] })
    expect(renderText(line)).toBe('See [the guide](https://example.com/a%20b) first.')
  })

  it('escapes what Markdown would take as markup in plain text', () => {
    expect(renderText(Text({ children: '# not a *heading*' }))).toBe('\\# not a \\*heading\\*')
    // Preformatted text, such as a step's output, keeps its lines as they are in a fence
    expect(renderText(Text({ as: 'pre', children: 'npm ERR! *missing*\n  at build.js:4' }))).toBe('```\nnpm ERR! *missing*\n  at build.js:4\n```')
  })

  it('fills a link to an address from the record, and keeps it as written without one', () => {
    const toRecord = Link({ to: { kind: 'record', resource: 'tasks', key: '{{title}}' }, children: 'Open' })
    expect(renderText(toRecord, { record, basePath: '/admin' })).toBe('[Open](/admin/tasks/Fix%20the%20roof)')
    expect(renderText(toRecord)).toBe('[Open](/tasks/%7B%7Btitle%7D%7D)')
  })

  it('reads a field as its label alone without a record', () => {
    expect(renderText(Field({ source: 'status' }), { fields })).toBe('**Status**')
  })

  it('gives what a record card holds no record of the page around it', () => {
    const card = RecordCard({ resource: 'tasks', title: 'Latest', children: [Field({ source: 'title', label: 'Title' })] })
    expect(renderText(card, { record })).toBe('### [Latest](/tasks)\n\n**Title**')
  })

  it('leaves out what a condition hides when it has a record', () => {
    const shown = Show({ when: "status = 'in_progress'", children: Text({ children: 'Working' }) })
    const hidden = Show({ when: "status = 'done'", children: Text({ children: 'Done' }) })
    expect(renderText(Box({ children: [shown, hidden] }), { record })).toBe('Working')
    expect(renderText(Box({ children: [shown, hidden] }))).toBe('Working\n\nDone')
  })

  it('reads a boolean field named alone in a condition as a test that it is true', () => {
    const favorite = Show({ when: 'is_favorite', children: Text({ children: 'Saved' }) })
    const other = Show({ when: 'NOT is_favorite', children: Text({ children: 'Not saved' }) })
    expect(renderText(Box({ children: [favorite, other] }), { record: { is_favorite: true } })).toBe('Saved')
    expect(renderText(Box({ children: [favorite, other] }), { record: { is_favorite: false } })).toBe('Not saved')
  })

  it('reads stats and progress bars from fields of the record, through relations', () => {
    expect(renderText(Stat({ label: 'Plan', field: 'plan.seats' }), { record })).toBe('**Plan**: 10')
    expect(renderText(Progress({ label: 'Seats', value: 'seats', max: 'plan.seats' }), { record })).toBe('**Seats**: 3 / 10')
    expect(renderText(Progress({ label: 'Moved', value: 81, show: 'percent' }), { record })).toBe('**Moved**: 81%')
    expect(renderText(Progress({ label: '{{phase}}', barLabel: 'Move progress', value: 81, show: 'percent' }), { record: { phase: 'Copying' } })).toBe('**Copying**: 81%')
    expect(renderText(Progress({ barLabel: 'Move progress', value: 81, show: 'percent' }), { record })).toBe('**Move progress**: 81%')
  })

  it('reads a custom component as its fallback, or else as what it holds', () => {
    const Chart = component('SeatChart', { fallback: Stat({ label: 'Seats', value: 3 }) })
    const Panel = component<object>('Panel')
    expect(renderText(Chart({}))).toBe('**Seats**: 3')
    expect(renderText(Panel({ children: Text({ children: 'Inside' }) }))).toBe('Inside')
  })

  it('reads a custom component’s fallback in the list around it, even where its select gives its children a record', () => {
    const Picker = component<{ nodes: string; select: string }>('Picker', { reads: [{ resource: 'nodes', select: 'select' }], fallback: RecordRepeater({ children: Field({ source: 'title', label: false }) }) })
    const tree = RelatedList({ reference: 'tasks', target: 'project_id', children: Picker({ nodes: 'tasks', select: 'task' }) })
    const records = () => [{ title: 'Roof' }, { title: 'Walls' }]
    expect(renderText(tree, { record: { id: 1 }, records })).toBe('Roof\n\nWalls')
  })

  it('reads an Action in a list as its label without a count, as the text cannot tell which records it applies to, and one inside its RecordRepeater once per record', () => {
    const Approve = () => Action({ name: 'approve', label: 'Approve' })
    const tree = RelatedList({ reference: 'tasks', target: 'project_id', children: [Approve(), RecordRepeater({ children: [Field({ source: 'title', label: false }), Approve()] })] })
    const records = () => [{ title: 'Roof' }, { title: 'Walls' }, { title: 'Door' }]
    expect(renderText(tree, { record: { id: 1 }, records })).toBe('Approve\n\nRoof\n\nApprove\n\nWalls\n\nApprove\n\nDoor\n\nApprove')
    expect(renderText(RelatedList({ reference: 'tasks', target: 'project_id', children: Action({ name: 'archive', resource: 'projects', label: 'Archive' }) }), { record: { id: 1 }, records })).toBe('Archive')
  })

  it('takes a form of its own for a custom component', () => {
    const Panel = component('Panel')
    const forms = { Panel: (() => 'A panel') satisfies TextForm }
    expect(renderText(Page({ title: 'Home', children: Panel({}) }), { forms })).toBe('# Home\n\nA panel')
  })

  describe('a form of its own', () => {
    const page = Page({ title: 'Home', children: [Text({ children: 'One' }), Card({ title: 'Two', children: Text({ children: 'Three' }) })] })

    it('post-processes the children: a horizontal line between each', () => {
      const ruled: TextForm = ({ children }) => blocks(children, '\n\n---\n\n')
      expect(renderText(Box({ children: [Text({ children: 'One' }), Text({ children: 'Two' })] }), { forms: { Box: ruled } })).toBe('One\n\n---\n\nTwo')
      expect(renderText(Box({ children: [Text({ children: 'One' }), Text({ children: 'Two' })] }))).toBe('One\n\nTwo')
    })

    it('wraps the built-in form with text before and after', () => {
      const wrapped: TextForm = (context) => `Before\n\n${textForms.Card!(context)}\n\nAfter`
      expect(renderText(page, { forms: { Card: wrapped } })).toBe('# Home\n\nOne\n\nBefore\n\n### Two\n\nThree\n\nAfter')
    })

    it('uses the default as is', () => {
      expect(renderText(page, { forms: { Card: childrenText } })).toBe('# Home\n\nOne\n\nThree')
    })
  })
})

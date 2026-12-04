import { describe, expect, it } from 'vitest'
import { Page, RecordCard } from './blocks'
import { pageProblems } from './check-page'
import { structureProblems } from './check-structure'
import { compileReadPlan } from './compile-read-plan'
import { Diff } from './diff'
import { Text } from './elements'
import { ArrayField, ReferenceManyField } from './list-blocks'
import type { LayoutChildren, LayoutNode } from './node'
import { pruneTree } from './prune-page'
import { field, model, models } from './testing/models'

const input = { models, actions: () => new Set<string>() }
const inInvoice = (children: LayoutChildren) => Page({ title: 'x', children: RecordCard({ resource: 'invoices', recordKey: '1', children }) })
const card = '<Page> › <RecordCard resource="invoices">'

describe('Diff', () => {
  it('reads its source from the record around it', () => {
    const tree = inInvoice(Diff({ source: 'memo', emptyText: 'No changes' }))
    expect(structureProblems(tree)).toEqual([])
    expect(pageProblems({ name: 'x', title: 'x', tree }, input)).toEqual([])
    expect(compileReadPlan(tree, { models }).plan.reads[0]!.fields).toContain('memo')
  })

  it('fails on a source no record around it has, naming the closest field', () => {
    const tree = inInvoice(Diff({ source: 'meme' }))
    expect(pageProblems({ name: 'x', title: 'x', tree }, input)).toEqual([`${card} › <Diff source="meme">: "meme" is no field of invoices; did you mean memo?`])
  })

  it('needs a record, and stands on its own outside a line of text', () => {
    expect(structureProblems(Page({ title: 'x', children: Diff({ source: 'memo' }) }))).toEqual(['<Page> › <Diff source="memo">: needs a record: put it inside a RecordCard, a CardRow or a RecordsIterator'])
    expect(structureProblems(inInvoice(Text({ children: Diff({ source: 'memo' }) })))[0]).toContain('holds text')
  })
})

// Review comments on an invoice's memo, each at a line of the patch it holds
const commentModels = {
  ...models,
  comments: model('comments', [
    field('id', 'integer', { readOnly: true }),
    field('invoice_id', 'integer'),
    field('file', 'text'),
    field('at_line', 'integer'),
    field('side', 'text'),
    field('author', 'text'),
    field('body', 'text'),
    field('secret', 'text', { sensitive: true }),
  ]),
}
const notes = { path: 'file', line: 'at_line', side: 'side', author: 'author', text: 'body' }
const commented = (diff: LayoutNode) => inInvoice(ReferenceManyField({ reference: 'comments', target: 'invoice_id', children: diff }))
const commentsRead = (tree: LayoutNode) => compileReadPlan(tree, { models: commentModels }).plan.reads.find((read) => read.resource === 'comments')!

describe('Diff notes', () => {
  it('are the records of the list around it, whose read asks for the fields they name', () => {
    const tree = commented(Diff({ source: 'memo', notes }))
    expect(structureProblems(tree)).toEqual([])
    expect(pageProblems({ name: 'x', title: 'x', tree }, { ...input, models: commentModels })).toEqual([])
    expect(commentsRead(tree).fields).toEqual(expect.arrayContaining(['file', 'at_line', 'side', 'author', 'body']))
    expect(compileReadPlan(tree, { models: commentModels }).plan.reads.find((read) => read.resource === 'invoices')!.fields).toContain('memo')
  })

  it('need a list of records around them', () => {
    expect(structureProblems(inInvoice(Diff({ source: 'memo', notes })))).toEqual([`${card} › <Diff source="memo">: "notes" are the records of the list around it: put it inside a ReferenceManyField or ReferenceArrayField`])
    expect(structureProblems(inInvoice(ArrayField({ source: 'memo', children: Diff({ source: 'memo', notes }) })))[0]).toContain('the items of an ArrayField have none')
  })

  it('take field names only, and name fields of the list that a note can show', () => {
    expect(structureProblems(commented(Diff({ source: 'memo', notes: { ...notes, color: 'red' } as typeof notes })))[0]).toContain('"notes" must be the fields of a note')
    const tree = commented(Diff({ source: 'memo', notes: { path: 'name', line: 'author', text: 'secret' } }))
    expect(pageProblems({ name: 'x', title: 'x', tree }, { ...input, models: commentModels })).toEqual([
      `${card} › <ReferenceManyField reference="comments"> › <Diff source="memo">: notes: unknown field "name" on comments`,
      `${card} › <ReferenceManyField reference="comments"> › <Diff source="memo">: notes: "author" is text; a note's line is a whole number field`,
      `${card} › <ReferenceManyField reference="comments"> › <Diff source="memo">: notes: "secret" is sensitive, so a note cannot show its value`,
    ])
  })

  it('go when the caller cannot read a field they name, and the patch stays', () => {
    const access = (hidden: string[]) => ({
      models: { ...commentModels, comments: { ...commentModels.comments!, fields: Object.fromEntries(Object.entries(commentModels.comments!.fields).filter(([name]) => !hidden.includes(name))) } },
      permissions: {},
      actions: () => new Set<string>(),
    })
    const diffOf = (hidden: string[]) => {
      const pruned = pruneTree(commented(Diff({ source: 'memo', notes })), access(hidden))!.tree
      return ((pruned.children[0] as LayoutNode).children[0] as LayoutNode).children[0] as LayoutNode
    }
    expect(diffOf([]).props.notes).toEqual(notes)
    expect(diffOf(['author']).props).toEqual({ source: 'memo' })
  })
})

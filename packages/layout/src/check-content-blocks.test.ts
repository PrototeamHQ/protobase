import { describe, expect, it } from 'vitest'
import { Action, Link, Page, RecordCard } from './blocks'
import { Banner } from './banner'
import { pageProblems } from './check-page'
import { structureProblems } from './check-structure'
import { compileReadPlan } from './compile-read-plan'
import { CodeBlock, CopyButton } from './copy-blocks'
import { Text } from './elements'
import { RelatedList, RecordRepeater } from './list-blocks'
import { Menu, MenuDivider } from './menu'
import type { LayoutChildren } from './node'
import { pruneTree } from './prune-page'
import { models } from './testing/models'

const input = { models, actions: (resource: string) => new Set(resource === 'invoices' ? ['send'] : []) }
const inInvoice = (children: LayoutChildren) => Page({ title: 'x', children: RecordCard({ resource: 'invoices', recordKey: '1', children }) })
const card = '<Page> › <RecordCard resource="invoices">'
const page = (children: LayoutChildren) => Page({ title: 'x', children })

describe('CodeBlock and CopyButton', () => {
  it('read a field of the record around them, which the read asks for', () => {
    const tree = inInvoice([CodeBlock({ source: 'memo' }), CopyButton({ source: 'number' })])
    expect(structureProblems(tree)).toEqual([])
    expect(pageProblems({ name: 'x', title: 'x', tree }, input)).toEqual([])
    expect(compileReadPlan(tree, { models }).plan.reads[0]!.fields).toEqual(expect.arrayContaining(['memo', 'number']))
  })

  it('need a record for a field, and a copy button copies a field or a text', () => {
    expect(structureProblems(page(CodeBlock({ source: 'memo' })))).toEqual(['<Page> › <CodeBlock source="memo">: needs a record: put it inside a RecordCard, a CardRow or a RecordRepeater'])
    expect(structureProblems(page(CopyButton({ value: 'npx protobase init' })))).toEqual([])
    expect(structureProblems(page(CopyButton({ source: 'memo' })))).toEqual(['<Page> › <CopyButton source="memo">: with "source" needs a record: put it inside a RecordCard, a CardRow or a RecordRepeater'])
    expect(structureProblems(inInvoice(CopyButton({ source: 'memo', value: 'x' } as never)))[0]).toContain('takes exactly one of "source"')
    expect(pageProblems({ name: 'x', title: 'x', tree: inInvoice(CopyButton({ value: 'Invoice {{numbr}}' })) }, input)[0]).toContain('"numbr"')
  })

  it('fail on a field the record does not have, and are left out for a caller who cannot read it', () => {
    expect(pageProblems({ name: 'x', title: 'x', tree: inInvoice(CodeBlock({ source: 'meme' })) }, input)).toEqual([`${card} › <CodeBlock source="meme">: "meme" is no field of invoices; did you mean memo?`])
    const hidden = { ...models, invoices: { ...models.invoices!, fields: Object.fromEntries(Object.entries(models.invoices!.fields).filter(([name]) => name !== 'memo')) } }
    const kept = pruneTree(inInvoice([CodeBlock({ source: 'memo' }), CopyButton({ source: 'memo' }), CopyButton({ value: 'x' })]), { models: hidden, permissions: {}, actions: () => new Set() })!
    expect(JSON.stringify(kept.tree)).not.toContain('"source":"memo"')
    expect(JSON.stringify(kept.tree)).toContain('"CopyButton"')
  })
})

describe('Menu', () => {
  const menu = (children: LayoutChildren) => Menu({ label: 'More', children })

  it('holds links and actions on one record', () => {
    expect(structureProblems(inInvoice(menu([Link({ href: 'https://example.com', children: 'Docs' }), MenuDivider({}), Action({ name: 'send' })])))).toEqual([])
    expect(pageProblems({ name: 'x', title: 'x', tree: inInvoice(menu(Action({ name: 'send' }))) }, input)).toEqual([])
  })

  it('refuses text, other blocks and an action that would run on each record of a list', () => {
    expect(structureProblems(page(menu(['Hello', Text({ children: 'x' })])))).toEqual([
      '<Page> › <Menu>: holds <Link>s, <Action>s and <MenuDivider>s only, not text; give the text a <Link>',
      '<Page> › <Menu>: holds <Link>s, <Action>s and <MenuDivider>s only, not a <Text>',
    ])
    const inList = inInvoice(RelatedList({ reference: 'invoices', target: 'id', children: RecordRepeater({ children: [] }) }))
    expect(structureProblems(inList)).toEqual([])
    const listed = Page({ title: 'x', children: RecordCard({ resource: 'invoices', recordKey: '1', children: RelatedList({ reference: 'invoices', target: 'id', children: menu(Action({ name: 'send' })) }) }) })
    expect(structureProblems(listed)[0]).toContain("a menu's action runs on one record")
  })

  it('is left out when the caller may run none of its items', () => {
    const tree = inInvoice(menu(Action({ name: 'send' })))
    expect(JSON.stringify(pruneTree(tree, { models, permissions: {}, actions: () => new Set(['send']) })!.tree)).toContain('"Menu"')
    expect(JSON.stringify(pruneTree(tree, { models, permissions: {}, actions: () => new Set() })?.tree ?? null)).not.toContain('"Menu"')
  })
})

describe('Banner', () => {
  it('takes a tone, and as an address notice a query parameter with a value of its own', () => {
    expect(structureProblems(page(Banner({ tone: 'success', param: 'checkout', value: 'done', children: Text({ children: 'Paid' }) })))).toEqual([])
    expect(structureProblems(page(Banner({ tone: 'loud' as never, children: 'x' })))[0]).toContain('"tone" must be info, success, warning, danger')
    expect(structureProblems(page(Banner({ value: 'done', children: 'x' })))).toEqual(['<Page> › <Banner>: "value" is the value of "param", which it needs'])
    expect(structureProblems(page(Banner({ param: 'check-out', children: 'x' })))[0]).toContain('"param" must be a query parameter\'s name')
  })
})

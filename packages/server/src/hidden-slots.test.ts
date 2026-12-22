import { describe, expect, it } from 'vitest'
import { RecordRepeater, RelatedList, Text, type LayoutNode } from '@protobase/layout'
import { f, resource } from '@protobase/schema'
import { withoutHiddenSlots } from './hidden-slots'

const orders = resource('orders')
  .table('orders')
  .fields({ id: f.integer().readOnly(), title: f.text(), margin: f.integer(), secret: f.text() })
  .primaryKey((r) => r.id)
const lines = resource('lines')
  .table('lines')
  .fields({ id: f.integer().readOnly(), order_id: f.integer().filterable(), title: f.text(), secret: f.text() })
  .primaryKey((r) => r.id)

const all = { orders: orders.toModel(), lines: lines.toModel() }
const without = (model: (typeof all)[keyof typeof all], hidden: string[]) => ({ ...model, fields: Object.fromEntries(Object.entries(model.fields).filter(([name]) => !hidden.includes(name))) })

const texts = (node: LayoutNode): string[] => node.children.flatMap((child) => (typeof child === 'string' ? [child] : texts(child)))

describe('withoutHiddenSlots', () => {
  it('empties a hidden field written bare, after @root or after this, and keeps a readable one', () => {
    const readable = { orders: without(all.orders, ['margin']), lines: all.lines }
    const tree = Text({ children: ['{{title}}: {{margin}}, {{@root.margin}}, {{this.margin}}, {{@root.title}}'] })
    expect(texts(withoutHiddenSlots(tree, 'orders', { all, readable }))).toEqual(['{{title}}: , , , {{@root.title}}'])
  })

  it("reads a slot inside a list's records against the listed record, not the outer one", () => {
    const readable = { orders: all.orders, lines: without(all.lines, ['secret']) }
    const tree = RelatedList({ reference: 'lines', target: 'order_id', children: [RecordRepeater({ children: [Text({ children: ['{{title}} {{secret}} {{../secret}}'] })] })] })
    expect(texts(withoutHiddenSlots(tree, 'orders', { all, readable }))).toEqual(['{{title}}  {{../secret}}'])
  })

  it("empties on a create page the answer of a field the caller may not give and what the form says of it, and keeps the form's own state", () => {
    const form = { all: new Set(['title', 'margin', 'error']), given: new Set(['title']) }
    const tree = Text({ children: ['{{@form.title}}|{{@form.margin}}|{{@form.errors.margin}}|{{@form.errors.title}}|{{@form.error}}'] })
    expect(texts(withoutHiddenSlots(tree, 'orders', { all, readable: all, form }))).toEqual(['{{@form.title}}|||{{@form.errors.title}}|{{@form.error}}'])
  })
})

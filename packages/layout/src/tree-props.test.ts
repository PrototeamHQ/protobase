import { describe, expect, it } from 'vitest'
import type { LayoutNode } from './node'
import { bodyPropProblems, fillChildren, valueProblems } from './tree-props'

const node = (props: LayoutNode['props']): LayoutNode => ({ type: 'Show', props, children: [] })

describe('tree props', () => {
  it('keep a list prop as it is, its nesting and its nulls', () => {
    const [filled] = fillChildren([{ type: 'Chart', props: { points: [[1, 2], [3, 4], null] }, children: [] }], {})
    expect((filled as LayoutNode).props.points).toEqual([[1, 2], [3, 4], null])
  })

  it('escape a value quoted inside a longer literal of a condition', () => {
    const [filled] = fillChildren([node({ when: "status = 'prefix {{@props.value}}'" })], { value: "it's" })
    expect((filled as LayoutNode).props.when).toBe("status = 'prefix it\\'s'")
    const [whole] = fillChildren([node({ when: "status = '{{@props.value}}'" })], { value: "it's" })
    expect((whole as LayoutNode).props.when).toBe("status = 'it\\'s'")
  })

  it('read only the props a use and a tree hold themselves, not inherited ones', () => {
    const model = { name: 'Example', props: { constructor: { kind: 'text' as const, optional: true } }, needs: 'page' as const, fields: [], children: [] }
    expect(valueProblems(model as never, {})).toEqual([])
    expect(bodyPropProblems([{ type: 'Text', props: {}, children: ['{{@props.toString}}'] }], {})).toEqual(['reads @props.toString, which it does not declare'])
  })

  it("let a Related take l.related's sort as text", async () => {
    const { Related } = await import('./record-item-blocks')
    expect(Related({ title: 'Tasks', resource: 'tasks', field: 'parent_id', sort: 'title asc' }).props.sort).toBe('title asc')
  })
})

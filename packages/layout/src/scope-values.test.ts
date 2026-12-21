import { describe, expect, it } from 'vitest'
import { Table, Thread } from './blocks'
import { customElement as component } from './testing/custom-element'
import { DateRangeField, NumberField } from './inline-fields'
import { fillComponentReads, fillProps, scopeValue, type ValueScope } from './scope-values'

const task = { id: 7, title: 'Ship it', status: 'open', a: { b: 'outer' } }
const claim = { id: 3, task_id: 7, status: 'claimed', a: { c: 'inner' } }
const scope: ValueScope = { stack: [{ record: task }, { record: claim, row: { index: 1, count: 2 } }], params: { window: '7d' } }

describe('scopeValue', () => {
  it('reads a bare name from the nearest record that has it, then outer ones', () => {
    expect(scopeValue(scope, 'status')).toBe('claimed')
    expect(scopeValue(scope, 'title')).toBe('Ship it')
    expect(scopeValue(scope, 'nope')).toBeUndefined()
  })

  it('reads the rest of a dotted name only from where its first name is (Dotted Names - Context Precedence)', () => {
    expect(scopeValue(scope, 'a.c')).toBe('inner')
    expect(scopeValue(scope, 'a.b')).toBeUndefined()
  })

  it('reads ../, this, @index, @first, @last and @params', () => {
    expect(scopeValue(scope, '../id')).toBe(7)
    expect(scopeValue(scope, 'this.id')).toBe(3)
    expect(scopeValue(scope, './title')).toBeUndefined()
    expect([scopeValue(scope, '@index'), scopeValue(scope, '@first'), scopeValue(scope, '@last')]).toEqual([1, false, true])
    expect(scopeValue(scope, '@params.window')).toBe('7d')
    expect(scopeValue({ ...scope, root: { id: 1 } }, '@root.id')).toBe(1)
    expect(scopeValue(scope, '../../id')).toBeUndefined()
  })

  it('reads only the values the page parameters hold, none an object inherits', () => {
    expect(scopeValue(scope, '@params.constructor')).toBeUndefined()
    expect(scopeValue(scope, '@params.toString')).toBeUndefined()
  })
})

describe('fillProps', () => {
  it("fills a field component's Intl options from the record", () => {
    const node = fillProps(NumberField({ source: 'amount', options: { style: 'currency', currency: '{{currency}}' } }), { stack: [{ record: { currency: 'GBP' } }] })
    expect(node.props.options).toEqual({ style: 'currency', currency: 'GBP' })
  })

  it('keeps the type of an option that is one whole path, and fills a path inside longer text as text', () => {
    const node = fillProps(NumberField({ source: 'amount', options: { useGrouping: '{{grouping}}', maximumFractionDigits: '{{digits}}', numberingSystem: '{{system}}n' } }), { stack: [{ record: { grouping: false, digits: 1, system: 'lat' } }] })
    expect(node.props.options).toEqual({ useGrouping: false, maximumFractionDigits: 1, numberingSystem: 'latn' })
  })

  it('leaves out options that read an empty value, such as the currency of a record without one', () => {
    const options = { style: 'currency', currency: '{{currency}}' }
    expect(fillProps(NumberField({ source: 'amount', options }), { stack: [{ record: { currency: null } }] }).props).toEqual({ source: 'amount' })
  })

  it('leaves out options that read a value Intl does not take, and keeps the others', () => {
    const options = { style: 'currency', currency: '{{currency}}' }
    expect(fillProps(NumberField({ source: 'amount', options }), { stack: [{ record: { currency: 'pounds' } }] }).props).toEqual({ source: 'amount' })
    const range = DateRangeField({ source: 'from', to: 'to', options: { timeZone: '{{zone}}' }, sameYear: { month: 'long' } })
    expect(fillProps(range, { stack: [{ record: { zone: 'Mars/Base' } }] }).props).toEqual({ source: 'from', to: 'to', sameYear: { month: 'long' } })
  })

  it("fills a thread's tool calls filter, from the record page's own record too", () => {
    const calls = { resource: 'tool_calls', filter: 'task_id = {{@root.id}}', name: 'tool', time: 'at', status: 'state' }
    const node = fillProps(Thread({ resource: 'notes', filter: 'task_id = {{@root.id}}', time: 'at', text: 'body', calls }), { stack: [], root: { id: 7 } })
    expect(node.props.filter).toBe('task_id = 7')
    expect(node.props.calls).toEqual({ ...calls, filter: 'task_id = 7' })
  })

  it('fills text props and filters, escaping a quoted value so any text stays one value', () => {
    const tricky: ValueScope = { stack: [{ record: { id: 3, title: `it's a "q" \\ b` } }] }
    const node = fillProps(Table({ resource: 'claims', title: 'Claims of {{title}}', filter: `task_id = {{id}} AND title = '{{title}}' AND note = "{{title}}"` }), tricky)
    expect(node.props.title).toBe(`Claims of it's a "q" \\ b`)
    expect(node.props.filter).toBe(`task_id = 3 AND title = 'it\\'s a "q" \\\\ b' AND note = "it's a \\"q\\" \\\\ b"`)
  })

  it('leaves an element without placeholders as it is, and a missing value empty', () => {
    const plain = Table({ resource: 'claims', title: 'Claims' })
    expect(fillProps(plain, scope)).toBe(plain)
    expect(fillProps(Table({ resource: 'claims', title: '[{{nope}}]' }), scope).props.title).toBe('[]')
  })
})

describe('fillComponentReads', () => {
  it('fills a filter two reads share once, so filled text that looks like a placeholder stays as it is', () => {
    const Network = component<{ nodes: string; edges: string; filter: string }>('Network', { reads: [{ resource: 'nodes', filter: 'filter' }, { resource: 'edges', filter: 'filter' }] })
    const tricky: ValueScope = { stack: [{ record: { title: '{{status}}', status: 'open' } }] }
    const node = fillComponentReads(Network({ nodes: 'tasks', edges: 'links', filter: "title = '{{title}}'" }), tricky)
    expect(node.props.filter).toBe("title = '{{status}}'")
  })
})

import { describe, expect, it } from 'vitest'
import { Card, Column, Field, defaultCardTree, type LayoutNode } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { checkCardTrees, withCardTrees, withDefaultCardTrees } from './view-card-trees'

const tickets = resource('tickets')
  .table('tickets')
  .fields({ id: f.integer().readOnly().filterable().sortable(), title: f.text(), status: f.enum(['open', 'done']).filterable() })
  .primaryKey((r) => r.id)

const models = { tickets: tickets.toModel() }
const input = { models, actions: () => new Set<string>() }
const ticketsView = (card: LayoutNode) =>
  view<typeof tickets>('tickets')
    .list((r, d) => ({ columns: [r.title], displays: [d.cards({ title: r.title }, { card }), d.board({ by: r.status }, { card })] }))
    .namedList('open', (v) => v.names({ singular: 'Open ticket', plural: 'Open tickets' }).list((r, d) => ({ columns: [r.title], displays: [d.cards({}, { card })] })))
    .toModel(models.tickets)

describe('checkCardTrees', () => {
  it("accepts a card that reads its record, and fails on one that does not fit a card or names a field it does not have, in each list's displays", () => {
    expect(() => checkCardTrees([ticketsView(Column({ children: [Field({ source: 'title', label: false }), Field({ source: 'status' })] }))], input)).not.toThrow()
    const typo = () => checkCardTrees([ticketsView(Field({ source: 'titel' }))], input)
    expect(typo).toThrow('View "tickets" display "cards" card: <Field source="titel">: "titel" is no field of tickets (@root); did you mean title?')
    expect(typo).toThrow('View "tickets" display "board" card: <Field source="titel">')
    expect(typo).toThrow('View "tickets" list "open" display "cards" card: <Field source="titel">')
    expect(() => checkCardTrees([ticketsView(Card({ title: 'x' }))], input)).toThrow('View "tickets" display "cards" card: <Card>: <Card> does not fit a card')
  })
})

describe('withCardTrees', () => {
  const access = (hidden: string[]) => ({
    models: { tickets: { ...models.tickets, fields: Object.fromEntries(Object.entries(models.tickets.fields).filter(([name]) => !hidden.includes(name))) } },
    permissions: {},
    actions: () => new Set<string>(),
  })
  const trees = (pruned: ReturnType<typeof withCardTrees>) => [...(pruned.list?.displays ?? []), ...(pruned.lists?.flatMap((named) => named.list?.displays ?? []) ?? [])].map((display) => 'cardTree' in display && display.cardTree)

  it('keeps what the caller may read of each card', () => {
    const kept = Column({ children: [Field({ source: 'title' })] })
    expect(trees(withCardTrees(ticketsView(Column({ children: [Field({ source: 'title' }), Field({ source: 'status' })] })), access(['status']), models))).toEqual([kept, kept, kept])
  })

  it('leaves out a card the caller can read nothing of, so the built-in card shows', () => {
    const pruned = withCardTrees(ticketsView(Field({ source: 'status' })), access(['status']), models)
    expect(trees(pruned)).toEqual([false, false, false])
    expect(pruned.list?.displays?.[0]).toEqual({ kind: 'cards', name: 'cards', title: 'title' })
  })
})

describe('withDefaultCardTrees', () => {
  it("gives each cards and board display without a tree of its own the default tree of its slots, the view's title its title", () => {
    const plain = view<typeof tickets>('tickets')
      .title((r) => r.title)
      .list((r, d) => ({ columns: [r.title], displays: [d.cards({ badge: r.status }), d.board({ by: r.status, subtitle: r.title })] }))
      .toModel(models.tickets)
    const [cards, board] = withDefaultCardTrees([plain], models)[0]!.list!.displays!
    expect(cards).toMatchObject({ cardTree: defaultCardTree({ title: 'title', badge: 'status' }) })
    expect(board).toMatchObject({ cardTree: defaultCardTree({ title: 'title', subtitle: 'title' }) })
    expect(() => checkCardTrees(withDefaultCardTrees([plain], models), input)).not.toThrow()
  })

  it('keeps a tree of its own, and gives a card component none', () => {
    const own = Field({ source: 'title' })
    expect(withDefaultCardTrees([ticketsView(own)], models)[0]!.list!.displays!.map((display) => 'cardTree' in display && display.cardTree)).toEqual([own, own])
    const Drawn = Object.assign(() => null, { blockName: 'TicketCard', custom: true })
    const component = view<typeof tickets>('tickets').list((r, d) => ({ columns: [r.title], displays: [d.cards({}, { card: Drawn })] })).toModel(models.tickets)
    expect(withDefaultCardTrees([component], models)[0]!.list!.displays![0]).not.toHaveProperty('cardTree')
  })
})

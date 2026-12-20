import { describe, expect, it } from 'vitest'
import { Card, Column, Field, type LayoutNode } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { checkCardTrees } from './view-card-trees'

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

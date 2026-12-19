import { describe, expect, it } from 'vitest'
import { Action, Card, Field, Image, Link, Progress, Show, Switch, Match } from './blocks'
import { cardText, cardTreeFields, cardTreeFindings, pruneCardTree } from './card-tree'
import { customElement as component } from './testing/custom-element'
import { Box, Column, Row, Text } from './elements'
import { ChipField, DateRangeField } from './inline-fields'
import { field, model } from './testing/models'

// A card of tickets: its title, status and progress, the team it points at and the team's name looked up with it

const models = {
  tickets: model('tickets', [
    field('id', 'integer', { readOnly: true }),
    field('title', 'text'),
    field('status', 'enum', { enumValues: ['open', 'done'] }),
    field('done_steps', 'integer'),
    field('steps', 'integer'),
    field('starts', 'date'),
    field('ends', 'date'),
    field('team', 'relation', { relation: { resource: 'teams', columns: ['team_id'] } }),
    { ...field('team_name', 'text'), lookup: { via: 'team', field: 'name' } },
  ]),
  teams: model('teams', [field('id', 'integer', { readOnly: true }), field('name', 'text')]),
}

const input = { models, actions: (resource: string) => new Set(resource === 'tickets' ? ['close'] : []) }
const findings = (tree: Parameters<typeof cardTreeFindings>[0]) => cardTreeFindings(tree, 'tickets', input)

describe('cardTreeFindings', () => {
  it("takes the card's blocks on the record's own fields, its relations and its lookups", () => {
    const tree = Column({
      children: [
        Row({ children: [Field({ source: 'title', label: false }), ChipField({ source: 'status' })] }),
        Show({ when: "status = 'open'", children: Progress({ value: 'done_steps', max: 'steps' }) }),
        Switch({ fallback: 'No team', children: Match({ when: 'NOT isNull(team)', children: Text({ children: 'Team {{team_name}}' }) }) }),
        Box({ children: [Field({ source: 'team' }), DateRangeField({ source: 'starts', to: 'ends' })] }),
        Image({ src: '/cover.svg', alt: 'Cover' }),
        Link({ href: 'https://example.com/tickets/{{id}}', children: 'Open' }),
        Action({ name: 'close' }),
      ],
    })
    expect(findings(tree)).toEqual({ problems: [], warnings: [] })
  })

  it('refuses a block that does not fit a card, naming those that do', () => {
    const Avatar = component<{ source: string }>('Avatar')
    expect(findings(Card({ children: Field({ source: 'title' }) })).problems[0]).toMatch(/^<Card>: <Card> does not fit a card, which holds only <Field>, <TextField>, .* <Action>, <CardTitle>, .* <CardDots>, <RelatedList>, <LinkedRecords>, <RecordRepeater>, <Stat> and text$/)
    expect(findings(Row({ children: Avatar({ source: 'title' }) })).problems[0]).toMatch(/^<Row> › <Avatar source="title">: <Avatar> does not fit a card/)
  })

  it('refuses what reads anything of its own, once per card', () => {
    expect(findings(Field({ source: 'team.name' })).problems).toEqual([
      `<Field source="team.name">: a card reads only its record's own fields, and "team.name" reads through a relation, which takes a read per card; a lookup field reads it with the list`,
    ])
    expect(findings(Show({ when: 'teams.count > 0', children: 'x' })).problems).toEqual([`<Show>: a card reads only its record's own fields, so it cannot count "teams"`])
    expect(findings(Text({ children: '{{@params.tab}}' })).problems).toEqual([`<Text>: a card reads only its record's own fields, and "@params.tab" is none`])
    expect(findings(Image({ function: 'cover' })).problems).toEqual(["<Image>: an <Image function> calls its function once per card; a card's picture takes `src`"])
    expect(findings(Action({ name: 'close', resource: 'teams' } as never)).problems).toEqual(["<Action resource=\"teams\" name=\"close\">: a card's action runs on its record, so it names no other resource"])
  })

  it('fails on a typo and on an action the view does not declare, as a record page tree does', () => {
    expect(findings(Field({ source: 'titel' })).problems).toEqual(['<Field source="titel">: "titel" is no field of tickets (@root); did you mean title?'])
    expect(findings(Action({ name: 'reopen' })).problems).toHaveLength(1)
  })
})

describe('cardTreeFields', () => {
  it('lists each field of the record the tree reads, once, from its fields, conditions and texts', () => {
    const tree = Column({ children: [Field({ source: 'title' }), Show({ when: "status = 'open'", children: Progress({ value: 'done_steps', max: 'steps' }) }), DateRangeField({ source: 'starts', to: 'ends' }), Text({ children: '{{@root.title}} {{team_name}}' })] })
    expect(cardTreeFields(tree, models.tickets)).toEqual(['title', 'status', 'done_steps', 'steps', 'starts', 'ends', 'team_name'])
  })
})

describe('pruneCardTree', () => {
  const access = (hidden: string[]) => ({
    models: { ...models, tickets: { ...models.tickets, fields: Object.fromEntries(Object.entries(models.tickets.fields).filter(([name]) => !hidden.includes(name))) } },
    permissions: {},
    actions: input.actions,
  })

  it('leaves out what the caller cannot read, the containers left empty, and the whole tree when nothing is left', () => {
    expect(pruneCardTree(Column({ children: [Row({ children: Field({ source: 'status' }) }), Box({ children: Field({ source: 'status' }) })] }), 'tickets', access(['status']))).toBeUndefined()
    const kept = pruneCardTree(Column({ children: [Field({ source: 'status' }), Field({ source: 'title' })] }), 'tickets', access(['status']))!
    expect(kept.children.map((child) => typeof child !== 'string' && child.props.source)).toEqual(['title'])
  })

  it('keeps a <Switch> with a fallback when its matches are left empty, and leaves one out without', () => {
    const tree = (fallback?: string) => Switch({ ...(fallback !== undefined && { fallback }), children: Match({ when: "title != ''", children: Field({ source: 'status' }) }) })
    expect(pruneCardTree(tree('Unknown'), 'tickets', access(['status']))?.props.fallback).toBe('Unknown')
    expect(pruneCardTree(tree(), 'tickets', access(['status']))).toBeUndefined()
  })
})

describe('cardText', () => {
  it("reads as the tree's text in one record", () => {
    const tree = Column({ children: [Text({ children: '{{title}}' }), Show({ when: "status = 'open'", children: 'Still open' })] })
    expect(cardText(tree, { title: 'Broken lift', status: 'open' })).toBe('Broken lift\n\nStill open')
    expect(cardText(tree, { title: 'Broken lift', status: 'done' })).toBe('Broken lift')
  })
})

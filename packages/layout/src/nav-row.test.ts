import { describe, expect, it } from 'vitest'
import { Card, Field, Show } from './blocks'
import { customElement as component } from './testing/custom-element'
import { Row, Text } from './elements'
import { navRowFields, navRowFindings, pruneNavRow } from './nav-row'
import { field, model } from './testing/models'

// A sidebar row of chat rooms: its members, its topic, and the team it points at

const models = {
  rooms: model('rooms', [field('id', 'integer', { readOnly: true }), field('topic', 'text'), field('member_ids', 'json'), field('archived', 'boolean'), field('team', 'relation', { relation: { resource: 'teams', columns: ['team_id'] } }), { ...field('team_name', 'text'), lookup: { via: 'team', field: 'name' } }]),
  teams: model('teams', [field('id', 'integer', { readOnly: true }), field('name', 'text')]),
}

const input = { models, actions: () => new Set<string>() }
const findings = (tree: Parameters<typeof navRowFindings>[0]) => navRowFindings(tree, 'rooms', input)

describe('navRowFindings', () => {
  it("takes fields, conditions and texts on the row's own record", () => {
    const tree = Row({ children: [Field({ source: 'member_ids', label: false }), Show({ when: 'archived = true', children: Text({ children: 'Archived: {{topic}}' }) })] })
    expect(findings(tree)).toEqual({ problems: [], warnings: [] })
    expect(findings(Field({ source: '@root.topic' })).problems).toEqual([])
  })

  it('refuses a block that does not fit a row, naming those that do', () => {
    const Avatar = component<{ source: string }>('Avatar')
    const fits = 'which holds only <Field>, <Show>, <Text>, <Row> and text'
    expect(findings(Card({ children: Field({ source: 'topic' }) })).problems).toEqual([`<Card>: <Card> does not fit a sidebar row, ${fits}`])
    expect(findings(Row({ children: Avatar({ source: 'topic' }) })).problems).toEqual([`<Row> › <Avatar source="topic">: <Avatar> does not fit a sidebar row, ${fits}`])
  })

  it("refuses a read beyond the record's own fields, which would take a read of its own", () => {
    expect(findings(Field({ source: 'team.name' })).problems).toEqual([`<Field source="team.name">: a row reads only its record's own fields, and "team.name" is none`])
    expect(findings(Field({ source: 'team' })).problems).toEqual([`<Field source="team">: a row reads only its record's own fields, and "team" points at another record, whose title takes another read`])
    expect(findings(Show({ when: 'teams.count > 0', children: 'x' })).problems).toEqual([`<Show>: a row reads only its record's own fields, so it cannot count "teams"`])
    expect(findings(Text({ children: 'Team {{team_name}}' })).problems).toEqual([`<Text>: a row reads only its record's own fields, and "team_name" is a lookup, which reads a linked record`])
    expect(findings(Text({ children: '{{@params.tab}}' })).problems).toEqual([`<Text>: a row reads only its record's own fields, and "@params.tab" is none`])
  })

  it('fails on a typo as a record page tree does', () => {
    expect(findings(Field({ source: 'topik' })).problems).toEqual(['<Field source="topik">: "topik" is no field of rooms (@root); did you mean topic?'])
  })
})

describe('navRowFields', () => {
  it('lists each field of the record the tree reads, once', () => {
    const tree = Row({ children: [Field({ source: 'member_ids' }), Show({ when: 'archived = true', children: Text({ children: '{{@root.topic}} {{topic}}' }) })] })
    expect(navRowFields(tree, models.rooms)).toEqual(['member_ids', 'archived', 'topic'])
  })
})

describe('pruneNavRow', () => {
  const access = (hidden: string[]) => ({
    models: { ...models, rooms: { ...models.rooms, fields: Object.fromEntries(Object.entries(models.rooms.fields).filter(([name]) => !hidden.includes(name))) } },
    permissions: {},
    actions: input.actions,
  })

  it('leaves out what the caller cannot read, and the whole tree when nothing is left', () => {
    expect(pruneNavRow(Field({ source: 'member_ids' }), 'rooms', access(['member_ids']))).toBeUndefined()
    const kept = pruneNavRow(Row({ children: [Field({ source: 'member_ids' }), Field({ source: 'topic' })] }), 'rooms', access(['topic']))!
    expect(kept.children.map((child) => typeof child !== 'string' && child.props.source)).toEqual(['member_ids'])
  })

  it('leaves out a <Row> or <Show> left with nothing in it, and keeps one with text', () => {
    expect(pruneNavRow(Row({ children: [Field({ source: 'topic' }), Show({ when: 'archived = true', children: Field({ source: 'topic' }) })] }), 'rooms', access(['topic']))).toBeUndefined()
    expect(pruneNavRow(Row({ children: [Show({ when: 'archived = true', children: 'Archived' }), Field({ source: 'topic' })] }), 'rooms', access(['topic']))?.children).toHaveLength(1)
  })

  it('keeps a <Show> whose children are left out while its fallback is left', () => {
    const show = (fallback: Parameters<typeof Show>[0]['fallback']) => Show({ when: 'archived = true', fallback, children: Field({ source: 'topic' }) })
    expect(pruneNavRow(show('Not archived'), 'rooms', access(['topic']))?.props.fallback).toBe('Not archived')
    expect(pruneNavRow(show(Field({ source: 'member_ids' })), 'rooms', access(['topic']))?.props.fallback).toMatchObject({ type: 'Field', props: { source: 'member_ids' } })
    expect(pruneNavRow(show(Field({ source: 'member_ids' })), 'rooms', access(['topic', 'member_ids']))).toBeUndefined()
  })
})

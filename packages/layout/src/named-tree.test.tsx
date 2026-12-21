/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import { Card, Page, RecordCard, Show } from './blocks'
import { Text } from './elements'
import { expandTrees, treeRegistry } from './expand-trees'
import { ChipField, DateField } from './inline-fields'
import { RecordsIterator, ReferenceManyField } from './list-blocks'
import { tree } from './named-tree'
import { field, model } from './testing/models'

// A repair shop's tickets, each with a due date and a status, and the badge that says how soon one is due

const models = {
  tickets: model('tickets', [field('id', 'integer', { readOnly: true }), field('title', 'text'), field('status', 'text'), field('due_at', 'timestamp')]),
  notes: model('notes', [field('id', 'integer', { readOnly: true }), field('ticket_id', 'integer'), field('body', 'text')]),
}

const DueBadge = tree('DueBadge', { needs: 'record', fields: ['due_at', 'status'], props: { soonDays: 'number?', label: 'text?' } }, ({ props }) => (
  <Show when={`due_at < now() + {{@props.soonDays}}d AND status != 'done'`}>
    <ChipField source="status" />
    <Text>{props.label}</Text>
    <DateField source="due_at" format="relative" />
  </Show>
))

const expand = (node: ReturnType<typeof Page>, root?: string) => {
  const trees = treeRegistry([node])
  return expandTrees(node, { models, trees, ...(root !== undefined && { root }) })
}

describe('tree', () => {
  it('stores a use as a Component element naming the tree, with the values given', () => {
    const use = <DueBadge soonDays={3} />
    expect(use).toMatchObject({ type: 'Component', props: { name: 'DueBadge', props: { soonDays: 3 } }, children: [] })
    expect(use.tree?.body).toEqual([expect.objectContaining({ type: 'Show', props: { when: "due_at < now() + {{@props.soonDays}}d AND status != 'done'" } })])
  })

  it('names the file that declares it', () => {
    expect(DueBadge.tree.file).toContain('named-tree.test.tsx')
  })

  it('refuses a body that reads a prop it does not declare', () => {
    expect(() => tree('Broken', {}, <Text>{'{{@props.title}}'}</Text>)).toThrow("tree('Broken') reads @props.title, which it does not declare")
  })

  it('refuses elements read inside text', () => {
    expect(() => tree('Broken', { props: { extra: 'elements' } }, <Text>{'Extra: {{@props.extra}}'}</Text>)).toThrow('reads the elements of @props.extra inside text or a condition')
  })

  it('refuses the name of a built-in block, and fields without a record', () => {
    expect(() => tree('Card', {}, [])).toThrow('"Card" is a built-in block')
    expect(() => tree('Bad', { fields: ['status'] }, [])).toThrow("add needs: 'record'")
    expect(() => tree('Bad', { props: { size: 'huge' as 'text' } }, [])).toThrow('declares the prop "size" as "huge"')
  })
})

describe('expandTrees', () => {
  it("replaces a use with the tree's body, filled with its values and marked with its name", () => {
    const { tree: expanded, problems } = expand(<Card><DueBadge soonDays={3} label="Due soon" /></Card>, 'tickets')
    expect(problems).toEqual([])
    expect(expanded).toEqual({
      type: 'Card',
      props: {},
      children: [
        {
          type: 'Show',
          props: { when: "due_at < now() + 3d AND status != 'done'" },
          children: [
            { type: 'ChipField', props: { source: 'status' }, children: [] },
            { type: 'Text', props: {}, children: ['Due soon'] },
            { type: 'DateField', props: { source: 'due_at', format: 'relative' }, children: [] },
          ],
          from: 'DueBadge',
        },
      ],
    })
  })

  it('leaves out a prop a use leaves out, where the body places it whole', () => {
    const { tree: expanded } = expand(<Card><DueBadge soonDays={3} /></Card>, 'tickets')
    expect(JSON.stringify(expanded)).not.toContain('@props')
    expect(expanded.children[0]).toMatchObject({ children: [{ type: 'ChipField' }, { type: 'Text', children: [] }, { type: 'DateField' }] })
  })

  it('reads a prop as a name in a condition, as a literal', () => {
    const Status = tree('StatusIs', { needs: 'record', props: { status: 'text', children: 'elements' } }, ({ props }) => <Show when="status = @props.status">{props.children}</Show>)
    const { tree: expanded } = expand(<Card><Status status="it's done"><Text>Done</Text></Status></Card>, 'tickets')
    expect(expanded.children[0]).toMatchObject({ type: 'Show', props: { when: `status = "it's done"` }, children: [{ type: 'Text', children: ['Done'] }] })
  })

  it('escapes a value quoted in a condition', () => {
    const Status = tree('StatusQuoted', { needs: 'record', props: { status: 'text' } }, <Show when="status = '{{@props.status}}'"><Text>x</Text></Show>)
    const { tree: expanded } = expand(<Card><Status status="it's" /></Card>, 'tickets')
    expect(expanded.children[0]).toMatchObject({ props: { when: "status = 'it\\'s'" } })
  })

  it('keeps the slots of the records around it, which fill as it draws', () => {
    const Title = tree('TicketTitle', { needs: 'record', props: { prefix: 'text' } }, <Text>{'{{@props.prefix}} {{title}}'}</Text>)
    const { tree: expanded } = expand(<Card><Title prefix="Ticket" /></Card>, 'tickets')
    expect(expanded.children[0]).toMatchObject({ type: 'Text', children: ['Ticket {{title}}'], from: 'TicketTitle' })
  })

  it('expands a named tree inside another, each with its own props', () => {
    const Row = tree('TicketRow', { needs: 'record', props: { days: 'number' } }, ({ props }) => (
      <Card title="{{title}}">
        <DueBadge soonDays={props.days} />
      </Card>
    ))
    const { tree: expanded, problems } = expand(<Page title="Tickets"><Row days={5} /></Page>, 'tickets')
    expect(problems).toEqual([])
    expect(expanded.children[0]).toMatchObject({ type: 'Card', from: 'TicketRow', children: [{ type: 'Show', from: 'DueBadge', props: { when: "due_at < now() + 5d AND status != 'done'" } }] })
  })

  it('checks a use where it sits: the record its tree needs, and the fields that record has', () => {
    expect(expand(<Page title="Home"><DueBadge /></Page>).problems).toEqual(['<Page> › <DueBadge>: DueBadge needs a record around it'])
    const inNotes = (
      <ReferenceManyField reference="notes" target="ticket_id">
        <RecordsIterator>
          <DueBadge />
        </RecordsIterator>
      </ReferenceManyField>
    )
    expect(expand(inNotes, 'tickets').problems).toEqual([
      expect.stringContaining('<DueBadge>: DueBadge reads "due_at": '),
      expect.stringContaining('<DueBadge>: DueBadge reads "status": '),
    ])
  })

  it("checks a use's props: unknown, missing and of another kind", () => {
    const Count = tree('Count', { props: { value: 'number', field: 'field?' } }, <Text>{'{{@props.value}}'}</Text>)
    const wrong = { value: 'three', colour: 'red' } as unknown as { value: number }
    const { problems } = expand(<Card><Count {...wrong} /><Count value={1} field="nope" /></Card>, 'tickets')
    expect(problems).toEqual([
      '<Card> › <Count>: Count has no prop "colour"; it takes value, field',
      '<Card> › <Count>: Count\'s prop "value" must be a number, not "three"',
      expect.stringMatching(/^<Card> › <Count>: Count reads "nope": .*nope/),
    ])
  })

  it('refuses a tree that uses itself', () => {
    const Inner = tree('Loop', {}, <Text>x</Text>)
    const looped = { ...Inner.tree, body: [<Inner />] }
    const node = { type: 'Component', props: { name: 'Loop', props: {} }, children: [], tree: looped }
    const trees = new Map([['Loop', looped]])
    expect(expandTrees(<Card>{node}</Card>, { models, trees }).problems).toEqual(['<Card> › <Loop> › <Loop>: Loop uses itself, through Loop › Loop'])
  })

  it('returns a tree that uses none as it is', () => {
    const page = <Page title="Home"><Text>Hi</Text></Page>
    expect(expandTrees(page, { models, trees: new Map() }).tree).toBe(page)
  })
})

describe('treeRegistry', () => {
  it('gathers the trees the config reaches, those inside others too', () => {
    const Outer = tree('Outer', {}, <Card><DueBadge /></Card>)
    expect([...treeRegistry([<Page title="x"><Outer /></Page>]).keys()]).toEqual(['Outer', 'DueBadge'])
  })

  it('refuses two trees of one name, naming their files', () => {
    const One = tree('Twice', {}, <Text>one</Text>)
    const other = { ...tree('Twice', {}, <Text>two</Text>).tree, file: '/app/config/other.tsx' }
    const use = { type: 'Component', props: { name: 'Twice', props: {} }, children: [], tree: other }
    expect(() => treeRegistry([<Card><One /></Card>, <Card>{use}</Card>])).toThrow(/Two named trees are called "Twice": one in .*named-tree\.test\.tsx, one in \/app\/config\/other\.tsx/)
  })

  it('keeps children given as none, takes a number among elements, nests a wrapper in itself, and expands a use in plain data', () => {
    const Wrapper = tree('Wrapper', { props: { children: 'elements' } }, ({ props }) => <Card title="Box">{props.children}</Card>)
    expect(Wrapper({ children: [] })).toMatchObject({ props: { props: { children: [] } } })
    const Labelled = tree('Labelled', { props: { content: 'elements' } }, ({ props }) => <Card title="Labelled">{props.content}</Card>)
    expect(expand(<Page title="Home"><Labelled content={3} /></Page>).problems).toEqual([])
    const nested = expand(<Page title="Home"><Wrapper><Wrapper>Inner</Wrapper></Wrapper></Page>)
    expect(nested.problems).toEqual([])
    expect(JSON.stringify(nested.tree)).toContain('Inner')
    expect(JSON.stringify(nested.tree)).not.toContain('"Component"')
    const Mark = tree('Mark', {}, <Text>Mark</Text>)
    // A block's plain data holding a use, as a custom component's options may
    const holder = { type: 'Card', props: { title: 'x', options: { content: <Mark /> } }, children: [] }
    const data = expand(<Page title="Home">{holder}</Page>)
    expect(JSON.stringify(data.tree)).not.toContain('"Component"')
  })

  it("expands a caller's elements in the record the body puts around them, and forwards children through another tree", () => {
    const InCard = tree('InCard', { props: { children: 'elements' } }, ({ props }) => <RecordCard resource="tickets" recordKey="1">{props.children}</RecordCard>)
    const TicketTitle = tree('TicketTitle', { needs: 'record', fields: ['title'] }, <Text>{'{{title}}'}</Text>)
    expect(expand(<Page title="Home"><InCard><TicketTitle /></InCard></Page>).problems).toEqual([])
    const Inner = tree('Inner', { props: { children: 'elements' } }, ({ props }) => <Card title="Inner">{props.children}</Card>)
    const Outer = tree('Outer', { props: { children: 'elements' } }, ({ props }) => <Inner>{props.children}</Inner>)
    const forwarded = expand(<Page title="Home"><Outer>Forwarded</Outer></Page>)
    expect(forwarded.problems).toEqual([])
    expect(JSON.stringify(forwarded.tree)).toContain('"Forwarded"')
  })

  it('forwards a nested use of a tree through another tree, its own caller kept', () => {
    const Inner = tree('Inner', { props: { children: 'elements' } }, ({ props }) => <Card title="Inner">{props.children}</Card>)
    const Outer = tree('Outer', { props: { children: 'elements' } }, ({ props }) => <Inner>{props.children}</Inner>)
    const nested = expand(<Page title="Home"><Outer><Outer>text</Outer></Outer></Page>)
    expect(nested.problems).toEqual([])
    expect(JSON.stringify(nested.tree)).toContain('"text"')
  })
})

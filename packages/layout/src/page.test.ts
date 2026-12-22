import { describe, expect, it } from 'vitest'
import { Action, Card, ConnectedAccounts, ConnectedApps, DeleteAccount, Devices, Field, Grid, Link, ModalForm, Page, Passkeys, Password, Profile, Progress, RecordCard, RecordCards, RecordRow, Show, Stat, Table, TwoFactor } from './blocks'
import { customElement as component } from './testing/custom-element'
import { isPageDefinition, page } from './page'
import { billing } from './testing/billing'
import type { LayoutNode, LayoutValue } from './node'

const problems = (tree: LayoutNode) => {
  try {
    page('test', tree)
    return []
  } catch (error) {
    return (error as Error).message.split('\n').slice(1).map((line) => line.replace(/^\s+- /, ''))
  }
}

describe('page', () => {
  it('wants the organization a page works in to be one of the parameters it reads', () => {
    const organization = { param: 'workspace', notMember: 'Not yours' }
    expect(problems(Page({ title: 'Plans', organization }))).toEqual(['<Page>: organization: its param is one the page reads, so name it in params too'])
    expect(problems(Page({ title: 'Plans', params: ['workspace'], organization }))).toEqual([])
    expect(problems(Page({ title: 'Plans', params: ['workspace'], organization: { param: 'workspace' } as never })).length).toBe(1)
  })

  it('compiles a .tsx layout through @protobase/layout/jsx-runtime into a model', () => {
    const model = billing.toModel()
    expect(isPageDefinition(billing)).toBe(true)
    expect(model).toMatchObject({ name: 'billing', title: 'Billing', icon: 'credit-card', nav: { group: 'Account' } })
    expect(model.tree.type).toBe('Page')
    const [grid, cardRow, table, questions] = model.tree.children as LayoutNode[]
    expect(grid!.type).toBe('Grid')
    expect(cardRow!.props.actions).toMatchObject({ type: 'ModalForm', props: { mode: 'create', fields: ['brand', 'last4'] } })
    expect(table!.props).toEqual({ resource: 'invoices', sort: 'number desc', columns: ['number', 'status', 'total'], limit: 10, title: 'Invoices' })
    expect(questions!.children).toEqual(['Mail ', { type: 'Link', props: { href: 'mailto:billing@example.com' }, children: ['billing@example.com'] }, '3'])
    expect(JSON.parse(JSON.stringify(model))).toEqual(model)
  })

  it('hands out a copy, so a caller cannot change the definition', () => {
    const model = billing.toModel()
    model.tree.props.title = 'Changed'
    expect(billing.toModel().title).toBe('Billing')
    expect(billing.toModel().tree.props.title).toBe('Billing')
  })

  it('wants a Page at the root and nowhere else', () => {
    expect(problems(Card({ title: 'x' }))).toEqual(['the root element is <Card>, it must be <Page>'])
    expect(problems(Page({ title: 'a', children: Page({ title: 'b' }) }))).toEqual(['<Page> › <Page>: <Page> is only allowed as the root'])
  })

  it('names unknown, missing and mistyped props', () => {
    const tree: LayoutNode = { type: 'Page', props: { title: 'x' }, children: [{ type: 'Table', props: { colums: ['a'], limit: 0 }, children: [] }] }
    expect(problems(tree)).toEqual([
      '<Page> › <Table>: unknown prop "colums"; it takes resource, filter, sort, title, description, actions, columns, button, bulk, limit, display, empty, span, select, parent, parentKey, className',
      '<Page> › <Table>: "limit" must be a positive whole number',
      '<Page> › <Table>: "resource" is required, or put it inside a RelatedList, LinkedRecords or FieldItems to draw that list',
    ])
  })

  it('lays a Page out in the centred column or the full width of the content pane', () => {
    expect(problems(Page({ title: 'x', width: 'full' }))).toEqual([])
    expect(problems(Page({ title: 'x', width: 'column' }))).toEqual([])
    expect(problems({ type: 'Page', props: { title: 'x', width: 'wide' }, children: [] })).toEqual(['<Page>: "width" must be column, full'])
  })

  it('lays RecordCards out stacked or in a carousel of cards a share of its width wide', () => {
    expect(problems(Page({ title: 'x', children: RecordCards({ resource: 'listings', layout: 'carousel', cardWidth: '1/3' }) }))).toEqual([])
    expect(problems(Page({ title: 'x', children: RecordCards({ resource: 'listings', layout: 'stack' }) }))).toEqual([])
    const wrong: LayoutNode = { type: 'Page', props: { title: 'x' }, children: [{ type: 'RecordCards', props: { resource: 'listings', layout: 'row', cardWidth: '3/4' }, children: [] }] }
    expect(problems(wrong)).toEqual([
      '<Page> › <RecordCards resource="listings">: "layout" must be stack, carousel',
      '<Page> › <RecordCards resource="listings">: "cardWidth" must be 1/4, 1/3, 1/2, 2/3',
    ])
  })

  it('spaces the cards of a RecordRow and RecordCards by whole pixels within range', () => {
    expect(problems(Page({ title: 'x', children: [RecordRow({ resource: 'listings', minWidth: 320, gap: 0 }), RecordCards({ resource: 'listings', layout: 'carousel', minWidth: 120, gap: 48 })] }))).toEqual([])
    const wrong: LayoutNode = {
      type: 'Page',
      props: { title: 'x' },
      children: [
        { type: 'RecordRow', props: { resource: 'listings', minWidth: 641, gap: 1.5 }, children: [] },
        { type: 'RecordCards', props: { resource: 'listings', gap: '12px' }, children: [] },
      ],
    }
    expect(problems(wrong)).toEqual([
      '<Page> › <RecordRow resource="listings">: "minWidth" must be a whole number of pixels from 120 to 640',
      '<Page> › <RecordRow resource="listings">: "gap" must be a whole number of pixels from 0 to 48',
      '<Page> › <RecordCards resource="listings">: "gap" must be a whole number of pixels from 0 to 48',
    ])
  })

  it('caps a Table at a number of records and opens it in a display, without pages', () => {
    const table = (props: Record<string, unknown>): LayoutNode => ({ type: 'Page', props: { title: 'x' }, children: [{ type: 'Table', props: { resource: 'listings', ...props }, children: [] }] })
    expect(problems(table({ limit: 8, display: 'cards' }))).toEqual([])
    expect(problems(table({ display: 3 }))).toEqual(['<Page> › <Table resource="listings">: "display" must be text'])
    expect(problems(table({ bulk: true }))).toEqual([])
    expect(problems(table({ bulk: 'yes' }))).toEqual(['<Page> › <Table resource="listings">: "bulk" must be true or false'])
    expect(problems(table({ pageSize: 8 }))).toEqual([
      '<Page> › <Table resource="listings">: unknown prop "pageSize"; it takes resource, filter, sort, title, description, actions, columns, button, bulk, limit, display, empty, span, select, parent, parentKey, className',
    ])
  })

  it('takes Table columns as names or names with a priority', () => {
    const table = (columns: unknown): LayoutNode => ({ type: 'Page', props: { title: 'x' }, children: [{ type: 'Table', props: { resource: 'listings', columns: columns as never }, children: [] }] })
    expect(problems(table(['title', { name: 'status', priority: 1 }]))).toEqual([])
    for (const wrong of [[{ name: 'status' }], [{ name: 'status', priority: 0 }], [{ name: 'status', priority: 1, width: 2 }], 'title']) {
      expect(problems(table(wrong))).toEqual([`<Page> › <Table resource="listings">: "columns" must be a list of field names or { name, priority }, such as ['title', { name: 'status', priority: 1 }]`])
    }
  })

  it('takes a row button on a Table as a label and an address or href, or a list of them', () => {
    const table = (button: unknown): LayoutNode => ({ type: 'Page', props: { title: 'x' }, children: [{ type: 'Table', props: { resource: 'tasks', button: button as never }, children: [] }] })
    const open = { label: '{{verb}}', to: { kind: 'record', resource: 'tasks', key: '{{id}}' } }
    const report = { label: 'Report', href: '{{report_url}}' }
    expect(problems(table(open))).toEqual([])
    expect(problems(table([report, open]))).toEqual([])
    const shape = '<Page> › <Table resource="tasks">: "button" must be a button, such as { label: \'Open\', to: { kind: \'record\', resource: \'orders\', key: \'{{id}}\' } } or { label: \'Report\', href: \'{{report_url}}\' }, or a list of them'
    expect(problems(table({ label: 'Open' }))).toEqual([shape])
    expect(problems(table([]))).toEqual([shape])
    expect(problems(table([report, { label: 'Open' }]))).toEqual([shape])
  })

  it('takes an Image as a function or a fixed src, and an optional alt, size and refresh in whole numbers', () => {
    const image = (props: Record<string, LayoutValue>): LayoutNode => ({ type: 'Page', props: { title: 'x' }, children: [{ type: 'Image', props, children: [] }] })
    const one = '<Page> › <Image>: takes exactly one of "function" (an API function draws it) and "src" (a fixed picture)'
    expect(problems(image({ function: 'system-map', alt: 'The system map', width: 320, height: 240, refresh: 60 }))).toEqual([])
    expect(problems(image({ src: '/logo.svg', alt: 'Logo', width: 64 }))).toEqual([])
    expect(problems(image({ src: 'https://example.com/hero.jpg', alt: '' }))).toEqual([])
    expect(problems(image({ src: '/logo.svg' }))).toEqual(['<Page> › <Image>: "alt" is required with "src": describe what it shows, or write alt="" when it only decorates'])
    expect(problems(image({ alt: 'x', width: 1.5 }))).toEqual(['<Page> › <Image>: "width" must be a positive whole number', one])
    expect(problems(image({ function: 'system-map', src: '/logo.svg' }))).toEqual([one])
  })

  it("wants a fixed Image's src on https or the app's own origin, and no refresh", () => {
    const image = (props: Record<string, LayoutValue>): LayoutNode => ({ type: 'Page', props: { title: 'x' }, children: [{ type: 'Image', props, children: [] }] })
    const where = '<Page> › <Image>: "src" must be an https: URL or a path on the app\'s own origin, such as /logo.svg'
    expect(problems(image({ src: 'http://example.com/a.png', alt: '' }))).toEqual([where])
    expect(problems(image({ src: '//example.com/a.png', alt: '' }))).toEqual([where])
    expect(problems(image({ src: 'javascript:alert(1)', alt: '' }))).toEqual([where])
    expect(problems(image({ src: '/a.png', alt: '', refresh: 60 }))).toEqual(['<Page> › <Image>: "refresh" is for a function\'s picture; a fixed "src" does not change'])
  })

  it('refuses children on blocks that take none, and unknown blocks', () => {
    const tree: LayoutNode = { type: 'Page', props: { title: 'x' }, children: [{ type: 'Stat', props: { label: 'a', value: 1 }, children: ['b'] }, { type: 'Sparkline', props: {}, children: [] }] }
    expect(problems(tree)).toEqual(['<Page> › <Stat>: takes no children', "<Page> › <Sparkline>: <Sparkline> is not a block: write a piece of your own as a named tree(), or a visual no block draws as a frame() element"])
  })

  it('wants a record around elements that show its fields', () => {
    const tree = Page({
      title: 'x',
      children: [
        Field({ source: 'a' }),
        Stat({ label: 's', field: 'a' }),
        Progress({ value: 'used' }),
        ModalForm({ mode: 'edit', label: 'Edit', fields: ['a'] }),
        Action({ name: 'go' }),
        RecordCard({ resource: 'plans', children: [Field({ source: 'name' }), ModalForm({ mode: 'edit', label: 'Edit', fields: ['name'] })] }),
        Progress({ value: 3, max: 10 }),
        Action({ name: 'go', resource: 'plans' }),
      ],
    })
    expect(problems(tree)).toEqual([
      '<Page> › <Field source="a">: needs a record: put it inside a RecordCard, a CardRow or a RecordRepeater',
      '<Page> › <Stat>: with "field" needs a record: put it inside a RecordCard, a CardRow or a RecordRepeater',
      '<Page> › <Progress>: with a field name needs a record: put it inside a RecordCard, a CardRow or a RecordRepeater',
      '<Page> › <ModalForm>: in edit mode needs a record: put it inside a RecordCard, a CardRow or a RecordRepeater, or name "resource" and "recordKey"',
      '<Page> › <Action name="go">: needs a record: put it inside a RecordCard, a CardRow or a RecordRepeater, or in a RelatedList or LinkedRecords to run on its records, or name "resource", or declare it with page(..., { actions })',
    ])
  })

  it('gives a RecordCard header the record, but not a CardRow header', () => {
    const tree = Page({
      title: 'x',
      children: [
        RecordCard({ resource: 'plans', actions: Action({ name: 'edit' }) }),
        { type: 'CardRow', props: { resource: 'plans', actions: Action({ name: 'add' }) }, children: [] },
      ],
    })
    expect(problems(tree)).toEqual(['<Page> › <CardRow resource="plans"> actions={<Action name="add">}: needs a record: put it inside a RecordCard, a CardRow or a RecordRepeater, or in a RelatedList or LinkedRecords to run on its records, or name "resource", or declare it with page(..., { actions })'])
  })

  it('wants exactly one source for a Stat, and parsable conditions', () => {
    const tree = Page({ title: 'x', children: [Stat({ label: 'a', value: 1, resource: 'plans' }), Stat({ label: 'b', value: 1, filter: "a = 'b'" }), Show({ when: 'status = ' })] })
    const found = problems(tree)
    expect(found.slice(0, 2)).toEqual(['<Page> › <Stat resource="plans">: takes exactly one of "value", "resource" (a count) and "field"', '<Page> › <Stat>: "filter" needs "resource"'])
    expect(found[2]).toMatch(/^<Page> › <Show>: "when" is not a valid condition: /)
  })

  it('wants a link to go to an address, or to an href that leaves the app', () => {
    const tree: LayoutNode = Page({
      title: 'x',
      children: [
        Link({ to: { kind: 'list', resource: 'invoices' }, children: 'Invoices' }),
        Link({ href: 'mailto:billing@example.com' }),
        Link({ href: 'invoices?filter=x' }),
        Link({ href: '//cdn.example/x' }),
        { type: 'Link', props: {}, children: [] },
        { type: 'Link', props: { to: 'invoices' }, children: [] },
      ],
    })
    expect(problems(tree)).toEqual([
      expect.stringMatching(/^<Page> › <Link>: href "invoices\?filter=x" is neither a URL nor a path on the app's own origin such as \/start; give a page of the app as `to`/),
      // A site without its scheme, which a link draws as text, as safeFieldUrl does
      '<Page> › <Link>: href "//cdn.example/x" names another site without its scheme, which a link shows as text; write it whole, such as https://cdn.example/x',
      '<Page> › <Link>: takes exactly one of "to" (an address in the app) and "href" (a link that leaves it)',
      "<Page> › <Link>: \"to\" must be an address, such as { kind: 'list', resource: 'orders' }",
    ])
  })

  it('leaves the props of custom components to the app', () => {
    const Sparkline = component<{ anything: string }>('Sparkline')
    expect(problems(Page({ title: 'x', children: Grid({ children: Sparkline({ anything: 'goes' }) }) }))).toEqual([])
  })

  it('checks the page name', () => {
    expect(() => page('Billing', Page({ title: 'x' }))).toThrow('must start with a lowercase letter')
    expect(() => page('billing/plans', Page({ title: 'x' }))).toThrow('only letters, digits and dashes')
  })

  it('keeps the account blocks to the account page, as they act on the signed-in person', () => {
    const blocks = [Profile({}), Password({}), Passkeys({}), TwoFactor({}), ConnectedAccounts({}), Devices({}), ConnectedApps({}), DeleteAccount({})]
    expect(() => page('account', Page({ title: 'Account', children: Grid({ children: blocks }) }))).not.toThrow()
    expect(problems(Page({ title: 'x', children: Card({ title: 'Mine', children: Passkeys({}) }) }))).toEqual([
      '<Page> › <Card> › <Passkeys>: <Passkeys> acts on the signed-in person\'s own account, so it is only allowed on the "account" page',
    ])
    expect(problems(Page({ title: 'x', children: blocks }))).toHaveLength(8)
  })

  it('reports every problem at once, under the page name', () => {
    expect(() => page('broken', Page({ title: 'x', children: [Field({ source: 'a' }), Table({ resource: 'r', limit: 1.5 })] }))).toThrow(
      'Page "broken" is not a valid layout:\n  - <Page> › <Field source="a">: needs a record: put it inside a RecordCard, a CardRow or a RecordRepeater\n  - <Page> › <Table resource="r">: "limit" must be a positive whole number',
    )
  })
})

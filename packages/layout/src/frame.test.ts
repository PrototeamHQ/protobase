import { describe, expect, it } from 'vitest'
import { Card, Image, Page, RecordCard } from './blocks'
import { pageProblems } from './check-page'
import { compileReadPlan } from './compile-read-plan'
import { frame } from './frame'
import { frameOwnProps, isFrameNode } from './frame-node'
import { frameConflicts, framesIn } from './frames-in'
import type { LayoutNode } from './node'
import type { PageModel } from './page'
import { prunePage } from './prune-page'
import { renderText } from './text/render-text'
import { models, restricted } from './testing/models'

const SpendMap = frame<{ title: string }>('SpendMap', {
  bundle: './spend-map/main.tsx',
  reads: { invoices: { resource: 'invoices', filter: "status = 'open'", sort: ['issuedOn desc'], fields: ['id', 'number', 'total'], limit: 50 } },
  actions: ['remind'],
  height: { min: 320, max: '80vh' },
  fallback: [Image({ function: 'spend_map_image', alt: 'Open invoices by total' })],
})

const page = (tree: LayoutNode): PageModel => ({ name: 'spend', title: 'Spend', tree })
const actions: Record<string, string[]> = { invoices: ['remind'], subscriptions: ['cancel'] }
const input = { models, actions: (resource: string) => new Set(actions[resource] ?? []), functions: new Set(['spend_map_image', 'console_ticket', 'console']) }
const access = (models: Parameters<typeof prunePage>[2]['models']) => ({ models, permissions: {}, actions: () => new Set<string>(), functions: () => true })

describe('frame', () => {
  it('makes an element that carries its spec, its reads in its props beside its own and its fallback', () => {
    const node = SpendMap({ title: 'Open' })
    expect(isFrameNode(node)).toBe(true)
    expect(node).toMatchObject({
      type: 'SpendMap',
      custom: true,
      children: [],
      frame: { needs: 'page', reads: ['invoices'], actions: ['remind'], height: { min: 320, max: '80vh' }, phone: 'frame' },
      fallback: [{ type: 'Image', props: { function: 'spend_map_image' } }],
    })
    expect(node.props).toEqual({ title: 'Open', invoices: 'invoices', 'invoices.filter': "status = 'open'", 'invoices.sort': 'issuedOn desc', 'invoices.fields': ['id', 'number', 'total'], 'invoices.limit': 50 })
    expect(isFrameNode(node) && frameOwnProps(node)).toEqual({ title: 'Open' })
  })

  it('allows the whole screen only when it says so', () => {
    expect(frame('Console', { bundle: './console.tsx', needs: 'record', fullscreen: true })({}).frame).toEqual({ needs: 'record', fullscreen: true, height: { min: 240 }, phone: 'frame' })
    expect(frame('Console', { bundle: './console.tsx', fullscreen: false })({}).frame).not.toHaveProperty('fullscreen')
    expect(() => frame('Console', { bundle: './console.tsx', fullscreen: 'yes' as never })).toThrow("frame('Console') fullscreen is true or false")
  })

  it('draws its fallback on phones by default when it edits a field', () => {
    expect(frame('Editor', { bundle: './editor.tsx', needs: 'form' })({}).frame).toEqual({ needs: 'form', height: { min: 240 }, phone: 'fallback' })
  })

  it('refuses what it cannot declare', () => {
    expect(() => frame('spendMap', { bundle: './a.tsx' })).toThrow('must be PascalCase')
    expect(() => frame('Table', { bundle: './a.tsx' })).toThrow('is a built-in block')
    expect(() => frame('Map', { bundle: './a.css' })).toThrow('bundle must name its entry module')
    expect(() => frame('Map', { bundle: './a.tsx', reads: { 'Open tasks': { resource: 'tasks' } } })).toThrow('read "Open tasks" must be a name')
    // A socket alone opens with the framework's own ticket, so it needs no ticket function of the app's
    expect(() => frame('Map', { bundle: './a.tsx', sockets: ['console'] })).not.toThrow()
    expect(() => frame('Map', { bundle: './a.tsx', sandbox: ['allow-same-origin' as never] })).toThrow('sandbox must list names')
    expect(() => frame('Map', { bundle: './a.tsx', height: { min: 400, max: 300 } })).toThrow('height.max')
  })

  it('refuses a prop named after one of its reads, and children', () => {
    expect(() => SpendMap({ title: 'x', invoices: 'other' } as never)).toThrow('<SpendMap invoices> takes the name of one of the frame')
    expect(() => SpendMap({ title: 'x', children: 'text' } as never)).toThrow('takes no children')
  })

  it('plans its reads with the page, one read each', () => {
    const { plan } = compileReadPlan(Page({ title: 'Spend', children: SpendMap({ title: 'Open' }) }), { models })
    expect(plan.reads).toEqual([{ block: '/children/0', part: 'invoices', kind: 'list', resource: 'invoices', filter: 'status = "open"', orderBy: 'issuedOn desc', pageSize: 50, fields: ['id', 'number', 'total'], etag: false }])
    expect(plan.outside).toEqual([])
  })

  it('plans a read of every page, which takes no limit and cannot sit inside the records of another', () => {
    const Every = frame('Every', { bundle: './a.tsx', reads: { invoices: { resource: 'invoices', filter: "status = 'open'", all: true } } })
    expect(Every({}).props).toEqual({ invoices: 'invoices', 'invoices.filter': "status = 'open'", 'invoices.all': true })
    expect(compileReadPlan(Page({ title: 'All', children: Every({}) }), { models }).plan.reads).toEqual([{ block: '/children/0', part: 'invoices', kind: 'list', resource: 'invoices', filter: 'status = "open"', pageSize: 500, all: true, etag: false }])
    expect(() => frame('Both', { bundle: './a.tsx', reads: { invoices: { resource: 'invoices', all: true, limit: 10 } } })).toThrow('read "invoices" reads every record with all, so it takes no limit')
    expect(() => frame('Odd', { bundle: './a.tsx', reads: { invoices: { resource: 'invoices', all: 'yes' as never } } })).toThrow('read "invoices" all is true or false')
    const Nested = frame('Nested', { bundle: './a.tsx', needs: 'record', reads: { plans: { resource: 'plans', filter: 'id = {{plan}}', all: true } } })
    const { problems } = compileReadPlan(Page({ title: 'x', children: RecordCard({ resource: 'subscriptions', children: Nested({}) }) }), { models })
    expect(problems).toEqual(['<Nested>: its read "plans" reads every page, which a read inside the records of another cannot'])
  })

  it('checks its actions and its place in the tree', () => {
    expect(pageProblems(page(Page({ title: 'Spend', children: SpendMap({ title: 'Open' }) })), input)).toEqual([])
    const Unknown = frame('Unknown', { bundle: './a.tsx', actions: ['archive'] })
    expect(pageProblems(page(Page({ title: 'x', children: Unknown({}) })), input)).toEqual(['<Page> › <Unknown>: frame action "archive" is no action of a record it can act on: it has no record around it and no reads'])
    const OfRecord = frame('OfRecord', { bundle: './a.tsx', needs: 'record', actions: ['cancel'], tickets: ['console_ticket', 'nope'], sockets: ['console'] })
    expect(pageProblems(page(Page({ title: 'x', children: OfRecord({}) })), input)).toEqual(['<Page> › <OfRecord>: <OfRecord> is a frame of a record, so it needs a record around it'])
    expect(pageProblems(page(Page({ title: 'x', children: RecordCard({ resource: 'subscriptions', children: OfRecord({}) }) })), input)).toEqual(['<Page> › <RecordCard resource="subscriptions"> › <OfRecord>: frame ticket "nope" is no API function of the app'])
    const OfList = frame('OfList', { bundle: './a.tsx', needs: 'list' })
    expect(pageProblems(page(Page({ title: 'x', children: OfList({}) })), input)).toEqual(['<Page> › <OfList>: <OfList> is a frame of a list, which draws in its own slot, not in a tree'])
  })

  it("takes related() in a read's filter as a list's, and is left out for a caller who cannot read what it ties to", () => {
    const Seats = frame('Seats', { bundle: './a.tsx', reads: { subscriptions: { resource: 'subscriptions', filter: 'status = "active" AND related(plan, plans.id, (seats > 2))' } } })
    const tree = page(Page({ title: 'Seats', children: [Card({ title: 'Map', children: Seats({}) })] }))
    expect(pageProblems(tree, input)).toEqual([])
    expect(compileReadPlan(tree.tree, { models }).plan.reads).toMatchObject([{ resource: 'subscriptions', filter: 'status = "active" AND related(plan, plans.id, (seats > 2))' }])
    expect(prunePage(tree, [], access(models))?.tree.children[0]).toMatchObject({ children: [{ type: 'Seats' }] })
    expect(prunePage(tree, [], access(restricted({ plans: ['seats'] })))?.tree.children[0]).toMatchObject({ children: [] })
    expect(prunePage(tree, [], access(restricted({}, {}, ['plans'])))?.tree.children[0]).toMatchObject({ children: [] })
  })

  it('keeps the frame with an optional read empty for a caller who cannot read it, and leaves it out over a required one', () => {
    const Map = frame('WorkMap', { bundle: './a.tsx', reads: { invoices: { resource: 'invoices', fields: ['id'] }, plans: { resource: 'plans', fields: ['id'], optional: true } } })
    expect(Map({}).frame).toMatchObject({ reads: ['invoices', 'plans'], optional: ['plans'] })
    const tree = page(Page({ title: 'Work', children: [Card({ title: 'Map', children: Map({}) })] }))
    const kept = prunePage(tree, [], access(restricted({}, {}, ['plans'])))?.tree.children[0] as LayoutNode
    const map = kept.children[0] as LayoutNode
    expect(map).toMatchObject({ type: 'WorkMap', frame: { reads: ['invoices', 'plans'] }, props: { invoices: 'invoices' } })
    expect(map.props).not.toHaveProperty('plans')
    expect(compileReadPlan(kept, { models: restricted({}, {}, ['plans']) }).plan.reads.map((read) => read.resource)).toEqual(['invoices'])
    expect(prunePage(tree, [], access(restricted({}, {}, ['invoices'])))?.tree.children[0]).toMatchObject({ children: [] })
  })

  it('stops startup on a read the API would refuse, naming the frame and the read', () => {
    const Bad = frame('Bad', { bundle: './a.tsx', reads: { open: { resource: 'subscriptions', filter: 'related(plan, prices.id)', sort: ['nope desc'] } } })
    expect(pageProblems(page(Page({ title: 'x', children: Bad({}) })), input)).toEqual([
      '<Page> › <Bad>: read "open": filter: related(plan, prices.id): unknown resource "prices"',
      expect.stringMatching(/^<Page> › <Bad>: read "open": sort: .*nope/),
    ])
  })

  it('is left out for a caller who cannot read its reads or the fields they name', () => {
    const tree = page(Page({ title: 'Spend', children: [Card({ title: 'Map', children: SpendMap({ title: 'Open' }) })] }))
    expect(prunePage(tree, [], access(models))?.tree.children[0]).toMatchObject({ children: [{ type: 'SpendMap' }] })
    expect(prunePage(tree, [], access(restricted({ invoices: ['total'] })))?.tree.children[0]).toMatchObject({ children: [] })
    expect(prunePage(tree, [], access(restricted({}, {}, ['invoices'])))?.tree.children[0]).toMatchObject({ children: [] })
  })

  it('hears the changes only of live resources, and of those the caller can read', () => {
    const liveModels = { ...models, invoices: { ...models.invoices!, live: true as const }, people: { ...models.people!, live: true as const } }
    const Activity = frame('Activity', { bundle: './a.tsx', changes: ['invoices', 'people'] })
    expect(Activity({}).frame?.changes).toEqual(['invoices', 'people'])
    expect(() => frame('Bad', { bundle: './a.tsx', changes: [''] })).toThrow("changes must list names such as ['tasks']")
    expect(pageProblems(page(Page({ title: 'x', children: Activity({}) })), { ...input, models: liveModels })).toEqual([])
    expect(pageProblems(page(Page({ title: 'x', children: Activity({}) })), input)).toEqual([
      '<Page> › <Activity>: frame changes "invoices" is no live resource of the app: only a .live() resource\'s changes reach the page',
      '<Page> › <Activity>: frame changes "people" is no live resource of the app: only a .live() resource\'s changes reach the page',
    ])
    const tree = page(Page({ title: 'x', children: [Activity({})] }))
    expect(prunePage(tree, [], access(models))?.tree.children[0]).toMatchObject({ frame: { changes: ['invoices', 'people'] } })
    expect(prunePage(tree, [], access(restricted({}, {}, ['people'])))?.tree.children[0]).toMatchObject({ frame: { changes: ['invoices'] } })
    expect(prunePage(tree, [], access(restricted({}, {}, ['people', 'invoices'])))?.tree.children[0]).not.toHaveProperty('frame.changes')
  })

  it('reads as its fallback in the text form', () => {
    const OfText = frame('OfText', { bundle: './a.tsx', fallback: 'Open invoices, as a map.' })
    expect(renderText(Page({ title: 'Spend', children: OfText({}) }), {})).toContain('Open invoices, as a map.')
  })
})

describe('framesIn', () => {
  it('finds frames in every slot of the config, and frames of one name declared otherwise', () => {
    const other = frame('SpendMap', { bundle: './other.tsx' })
    const config = { pages: [page(Page({ title: 'Spend', children: SpendMap({ title: 'Open' }) }))], views: [{ list: { displays: [{ kind: 'frame', frame: other({}) }] } }] }
    const found = framesIn(config)
    expect(found.map(({ name, at }) => [name, at])).toEqual([
      ['SpendMap', '/pages/0/tree/children/0'],
      ['SpendMap', '/views/0/list/displays/0/frame'],
    ])
    expect(frameConflicts(found)).toEqual(['frame "SpendMap" at /views/0/list/displays/0/frame is declared otherwise than at /pages/0/tree/children/0; give one frame one name'])
  })
})

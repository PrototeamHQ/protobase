import { Action, ListPage, RecordPage, Text, Trans, translations, type LayoutNode } from '@protobase/layout'
import { f, l, resource, view, type BlockElementModel, type ResourceModel, type ViewModel } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { forbidden } from '../../problem'
import type { ListParams, ToolRecords } from '../records'
import type { ToolContext } from '../tools'
import { pageTextTool } from './page-text-tool'

const ticketsResource = resource('tickets').table('tickets').fields({ id: f.integer().readOnly().filterable(), title: f.text(), state: f.enum(['open', 'done']).filterable() }).primaryKey((r) => r.id)
const tickets = ticketsResource.toModel()
const claims = resource('claims').table('claims').fields({ id: f.integer().readOnly(), ticket_id: f.relation('tickets').filterable(), who: f.text() }).primaryKey((r) => r.id).toModel()
const ticketsView = view<typeof ticketsResource>('tickets')
  .names({ singular: 'Ticket', plural: 'Tickets' })
  .title((r) => r.title)
  .fields((r) => ({ state: r.state.label('State').valueLabels({ open: 'Open', done: 'Done' }) }))
  .list((r) => ({ columns: [r.title, r.state] }))
  .layout((r) => [l.section('Issue', [r.title, r.state]), l.related('Claims', { resource: 'claims', field: 'ticket_id', columns: ['who'] })])
  .toModel(tickets)

const rows: Record<string, Record<string, unknown>[]> = { tickets: [{ id: 7, title: 'Broken lift', state: 'open' }], claims: [{ id: 1, ticket_id: 7, who: 'Sam' }] }

type Overrides = { views?: ViewModel[]; locale?: 'en' | 'nl'; estimated?: boolean; refused?: string; gets?: string[] }

const contextWith = (reads: string[], { views = [ticketsView], locale, estimated = false, refused, gets = [] }: Overrides = {}) =>
  ({
    ...(locale && { locale }),
    session: { user: { id: 1, roles: ['staff'] } },
    show: () => {},
    approve: () => Promise.reject(new Error('no approval')),
    records: {
      list: async (name: string, params: ListParams = {}) => {
        reads.push(`${name} ${params.filter ?? ''}${params.order_by ? ` by ${params.order_by}` : ''}`)
        if (name === refused) throw forbidden('no-list', `You may not list ${name}`)
        const items = rows[name]!
        return { items, next_page_token: '', total_size_estimate: 30_000, ...(!estimated && { total_size: items.length }) }
      },
      get: async (name: string, key: unknown) => (gets.push(`${name} ${String(key)}`), { record: rows[name]!.find((row) => String(row.id) === String(key))!, etag: '"1"' }),
    } as unknown as ToolRecords,
    resources: async () => ({ models: [tickets, claims] as ResourceModel[], views }),
  }) satisfies ToolContext

describe('page_text', () => {
  it('reads a list page as its title, filter and first records, in one read', async () => {
    const reads: string[] = []
    const text = await pageTextTool().run({ path: '/tickets?filter=state%3D%22open%22' }, contextWith(reads))
    expect(text).toBe(['# Tickets', '**Filter**: state="open"', '| id | title | State |\n| --- | --- | --- |\n| 7 | Broken lift | Open |'].join('\n\n'))
    expect(reads).toEqual(['tickets state="open"'])
  })

  it('reads a record page as its title, its sections and its related records, one read per related item', async () => {
    const reads: string[] = []
    const text = await pageTextTool().run({ path: '/tickets/7' }, contextWith(reads))
    expect(text).toBe(['# Broken lift', '## Issue', '**title**: Broken lift\n**State**: Open', '## Claims', '| who |\n| --- |\n| Sam |'].join('\n\n'))
    expect(reads).toEqual(['claims (ticket_id = 7)'])
  })

  it("reads a record page without what the record's conditions do not show and without what shows only on the form", async () => {
    const conditional = view<typeof ticketsResource>('tickets')
      .title((r) => r.title)
      .layout((r) => [l.section('Issue', [r.title]), l.section('Closed', [r.state], { when: 'state = "done"' }), l.section('Edit', [r.state], { when: 'editing' })])
      .toModel(tickets)
    const reads: string[] = []
    expect(await pageTextTool().run({ path: '/tickets/7' }, contextWith(reads, { views: [conditional] }))).toBe(['# Broken lift', '## Issue', '**title**: Broken lift'].join('\n\n'))
    // The condition is evaluated on the record read, as the page evaluates it, so no list is read for it, and a field
    // that is not filterable, such as the title, may take part
    expect(reads).toEqual([])
    const open = view<typeof ticketsResource>('tickets').title((r) => r.title).layout((r) => [l.section('Open', [r.title], { when: 'title = "Broken lift"' })]).toModel(tickets)
    expect(await pageTextTool().run({ path: '/tickets/7' }, contextWith([], { views: [open] }))).toBe(['# Broken lift', '## Open', '**title**: Broken lift'].join('\n\n'))
  })

  it('reads an action disabled for the caller as disabled, and as their button for one it is not', async () => {
    const recordPage = RecordPage({ children: Action({ name: 'close', label: 'Close', disable: [{ when: 'NOT @user.roles:"admin"', reason: 'Admins only' }, { when: '@session.guest = true', reason: 'No guests' }] }) }) as unknown as BlockElementModel
    const views = [{ ...ticketsView, recordPage }]
    const read = (roles: string[], guest = false) => pageTextTool(undefined, { guest: () => guest }).run({ path: '/tickets/7' }, { ...contextWith([], { views }), session: { user: { id: 1, roles } } as never })
    expect(await read(['staff'])).toBe('Close (disabled: Admins only)')
    expect(await read(['admin'])).toBe('Close')
    expect(await read(['admin'], true)).toBe('Close (disabled: No guests)')
  })

  it('reads no tab whose condition does not hold for the record, as the page shows none', () => {
    const tabbed = view<typeof ticketsResource>('tickets')
      .title((r) => r.title)
      .layout((r) => [l.tab('Issue', [l.section('Issue', [r.title])]), l.tab('Closed', [l.section('Closed', [r.state])], { when: 'state = "done"' })])
      .toModel(tickets)
    return expect(pageTextTool().run({ path: '/tickets/7' }, contextWith([], { views: [tabbed] }))).resolves.not.toContain('Closed')
  })

  it('reads a related list the caller may not read as its heading, and the rest of the page', async () => {
    expect(await pageTextTool().run({ path: '/tickets/7' }, contextWith([], { refused: 'claims' }))).toBe(['# Broken lift', '## Issue', '**title**: Broken lift\n**State**: Open', '## Claims'].join('\n\n'))
  })

  it('reads a list in its view\'s sort when the address names none, and with no total when only an estimate is known', async () => {
    const sorted = view<typeof ticketsResource>('tickets').list((r) => ({ columns: [r.title], sort: [[r.title, 'desc']] })).toModel(tickets)
    const reads: string[] = []
    const text = await pageTextTool().run({ path: '/tickets' }, contextWith(reads, { views: [sorted], estimated: true }))
    expect(reads).toEqual(['tickets  by title desc'])
    expect(text).not.toContain('30000')
  })

  it("reads a page's own headings and its <Trans> in the caller's language", async () => {
    const texts = translations({ en: { welcome: 'All tickets' }, nl: { welcome: 'Alle tickets' } })
    const page = ListPage({ children: [Text({ children: [Trans({ i18nKey: 'welcome' })] })] }) as LayoutNode
    const translated = { ...view<typeof ticketsResource>('tickets').toModel(tickets), listPage: page as BlockElementModel }
    expect(await pageTextTool(texts).run({ path: '/tickets' }, contextWith([], { views: [translated], locale: 'nl' }))).toBe('Alle tickets')
    expect(await pageTextTool().run({ path: '/tickets/7' }, contextWith([], { views: [], locale: 'nl' }))).toContain('## Gegevens')
    const empty = { ...view<typeof ticketsResource>('tickets').toModel(tickets) }
    const none = { ...contextWith([], { views: [empty], locale: 'nl' }), records: { ...contextWith([]).records, list: async () => ({ items: [], next_page_token: '' }) } as unknown as ToolRecords }
    expect(await pageTextTool().run({ path: '/tickets' }, none)).toContain('Geen records.')
  })

  it('refuses an earlier version of a record, which it would read as the record is now', async () => {
    const reads: string[] = []
    const gets: string[] = []
    expect(await pageTextTool().run({ path: '/tickets/7?version=2' }, contextWith(reads, { gets }))).toContain('cannot read an earlier version, such as version 2')
    expect(reads).toEqual([])
    expect(gets).toEqual([])
  })

  it('says what it reads for another address', async () => {
    expect(await pageTextTool().run({ path: '/' }, contextWith([]))).toContain('Pass the address of a list page')
  })
})

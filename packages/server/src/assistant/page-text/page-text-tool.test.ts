import { ListPage, Text, Trans, translations, type LayoutNode } from '@protobase/layout'
import { f, l, resource, view, type BlockElementModel, type ResourceModel, type ViewModel } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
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

type Overrides = { views?: ViewModel[]; locale?: 'en' | 'nl'; estimated?: boolean }

const contextWith = (reads: string[], { views = [ticketsView], locale, estimated = false }: Overrides = {}) =>
  ({
    ...(locale && { locale }),
    session: { user: { id: 1, roles: ['staff'] } },
    show: () => {},
    approve: () => Promise.reject(new Error('no approval')),
    records: {
      list: async (name: string, params: ListParams = {}) => {
        reads.push(`${name} ${params.filter ?? ''}${params.order_by ? ` by ${params.order_by}` : ''}`)
        // A condition that the record is done holds for none of them
        const items = params.filter?.includes('state = "done"') ? [] : rows[name]!
        return { items, next_page_token: '', total_size_estimate: 30_000, ...(!estimated && { total_size: items.length }) }
      },
      get: async (name: string, key: unknown) => ({ record: rows[name]!.find((row) => String(row.id) === String(key))!, etag: '"1"' }),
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
    expect(reads).toEqual(['tickets (id = 7) AND (state = "done")'])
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
  })

  it('refuses an earlier version of a record, which it would read as the record is now', async () => {
    const reads: string[] = []
    expect(await pageTextTool().run({ path: '/tickets/7?version=2' }, contextWith(reads))).toContain('cannot read an earlier version, such as version 2')
    expect(reads).toEqual([])
  })

  it('says what it reads for another address', async () => {
    expect(await pageTextTool().run({ path: '/' }, contextWith([]))).toContain('Pass the address of a list page')
  })
})

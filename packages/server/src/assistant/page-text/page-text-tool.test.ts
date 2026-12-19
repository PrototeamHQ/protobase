import { f, l, resource, view, type ResourceModel, type ViewModel } from '@protobase/schema'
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

const contextWith = (reads: string[]) =>
  ({
    session: { user: { id: 1, roles: ['staff'] } },
    show: () => {},
    approve: () => Promise.reject(new Error('no approval')),
    records: {
      list: async (name: string, params: ListParams = {}) => {
        reads.push(`${name} ${params.filter ?? ''}`)
        return { items: rows[name]!, next_page_token: '', total_size_estimate: rows[name]!.length, total_size: rows[name]!.length }
      },
      get: async (name: string, key: unknown) => ({ record: rows[name]!.find((row) => String(row.id) === String(key))!, etag: '"1"' }),
    } as unknown as ToolRecords,
    resources: async () => ({ models: [tickets, claims] as ResourceModel[], views: [ticketsView] as ViewModel[] }),
  }) satisfies ToolContext

describe('page_text', () => {
  it('reads a list page as its title, filter and first records, in one read', async () => {
    const reads: string[] = []
    const text = await pageTextTool().run({ path: '/tickets?filter=state%3D%22open%22' }, contextWith(reads))
    expect(text).toBe(['# Tickets', '**Filter**: `state="open"`', '| id | title | State |\n| --- | --- | --- |\n| 7 | Broken lift | Open |'].join('\n\n'))
    expect(reads).toEqual(['tickets state="open"'])
  })

  it('reads a record page as its title, its sections and its related records, one read per related item', async () => {
    const reads: string[] = []
    const text = await pageTextTool().run({ path: '/tickets/7' }, contextWith(reads))
    expect(text).toBe(['# Broken lift', '## Issue', '**title**: Broken lift\n**State**: Open', '## Claims', '| who |\n| --- |\n| Sam |'].join('\n\n'))
    expect(reads).toEqual(['claims (ticket_id = 7)'])
  })

  it('says what it reads for another address', async () => {
    expect(await pageTextTool().run({ path: '/' }, contextWith([]))).toContain('Pass the address of a list page')
  })
})

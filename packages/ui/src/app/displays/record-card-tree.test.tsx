// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createClient } from '@protobase/client'
import { CardFavorite, CardFooter, CardTitle, ChipField, Column, Field, Link, Show, Text } from '@protobase/layout'
import { f, resource, type ViewModel } from '@protobase/schema'
import { ApiProvider } from '../../data/api-provider'
import { MetaContext } from '../../data/meta-context'
import type { MetaData } from '../../data/meta-data'
import { Router } from '../router'
import { RecordCard } from './record-card'
import { TreeRendering } from '../pages/render-node'

const teams = resource('teams').table('teams').fields({ id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id).toModel()
const tickets = resource('tickets')
  .table('tickets')
  .fields({ id: f.integer().readOnly(), title: f.text(), state: f.enum(['open', 'done']), team: f.relation('teams') })
  .primaryKey((r) => r.id)
  .toModel()
const view = { fields: {} } as unknown as ViewModel
const meta = { resources: { tickets, teams }, views: { tickets: view, teams: { fields: {} } } } as unknown as MetaData

const card = (cardTree: unknown, record: Record<string, unknown>, extra: object = {}) => {
  const requests: string[] = []
  const client = createClient({ fetch: async (url: string | URL | Request) => (requests.push(String(url)), new Response('{}')) } as never)
  const html = renderToStaticMarkup(
    <ApiProvider client={client} queryClient={new QueryClient()}>
      <MetaContext.Provider value={meta}>
        <Router initialUrl="/">
          <TreeRendering>
            <RecordCard model={tickets} view={view} display={{ kind: 'cards', name: 'cards', title: 'title', ...(cardTree !== undefined && { cardTree: cardTree as never }), ...extra }} row={{ key: String(record.id), record, labels: { team: 'Platform' } }} />
          </TreeRendering>
        </Router>
      </MetaContext.Provider>
    </ApiProvider>,
  )
  return { html, requests }
}

describe("a card drawn from the display's tree", () => {
  const tree = Column({
    children: [
      Text({ children: '{{title}}' }),
      ChipField({ source: 'state' }),
      Field({ source: 'team', label: false }),
      Show({ when: "state = 'open'", children: Link({ to: { kind: 'record', resource: 'teams', key: '{{team}}' }, children: 'Report' }) }),
    ],
  })

  it('draws the tree in its record, the relation named as the list read named it, under one link named by the title', () => {
    const { html, requests } = card(tree, { id: 7, title: 'Broken lift', state: 'open', team: 3 })
    expect(html).toContain('Broken lift')
    expect(html).toContain('>Platform</a>')
    expect(html).toMatch(/<a href="\/teams\/3"[^>]*>Report<\/a>/)
    expect(html).toMatch(/<a [^>]*data-card-link[^>]*><span class="sr-only">Broken lift<\/span><\/a>/)
    expect(requests).toEqual([])
  })

  it('leaves out what its conditions do not hold for', () => {
    expect(card(tree, { id: 8, title: 'Squeaky door', state: 'done', team: 3 }).html).not.toContain('Report')
  })
})

describe('a card drawn from the card blocks', () => {
  it("makes its title the card's one link, with its badge beside it", () => {
    const record = { id: 7, title: 'Broken lift', state: 'open', team: 3 }
    const { html } = card(Column({ children: [CardTitle({ source: 'title', badge: 'state' }), CardFavorite({}), CardFooter({ sources: ['state'] })] }), record)
    expect(html).toMatch(/<span class="flex items-start justify-between gap-2"><a [^>]*data-card-link[^>]*>Broken lift<\/a><span [^>]*>.*open<\/span><\/span>/)
    expect(html.match(/ data-card-link=/g)).toHaveLength(1)
    expect(html).not.toContain('aria-pressed')
  })

  it("draws the default tree of the display's slots without a tree of its own", () => {
    const { html } = card(undefined, { id: 7, title: 'Broken lift', state: 'open', team: 3 }, { badge: 'state' })
    expect(html).toMatch(/<a [^>]*data-card-link[^>]*>Broken lift<\/a>/)
    expect(html).toContain('open')
  })
})

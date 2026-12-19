// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createClient } from '@protobase/client'
import { f, resource, type ViewModel } from '@protobase/schema'
import { ApiProvider } from '../../data/api-provider'
import { MetaContext } from '../../data/meta-context'
import type { MetaData } from '../../data/meta-data'
import { Router } from '../router'
import { RecordCard } from './record-card'
import { TreeRendering } from '../pages/render-node'

const offers = resource('offers').table('offers').fields({ id: f.integer().readOnly(), title: f.text(), price: f.text() }).primaryKey((r) => r.id).toModel()
const view = { fields: { price: { html: true } } } as unknown as ViewModel
const meta = { resources: { offers }, views: { offers: view } } as unknown as MetaData

describe('a card of a resource with an HTML field', () => {
  it('shows an HTML amount as its text without tags', () => {
    const html = renderToStaticMarkup(
      <ApiProvider client={createClient({})} queryClient={new QueryClient()}>
        <MetaContext.Provider value={meta}>
          <Router initialUrl="/">
            <TreeRendering>
              <RecordCard model={offers} view={view} display={{ kind: 'cards', name: 'cards', title: 'title', amount: ['price'] }} row={{ key: '1', record: { id: 1, title: 'Offer', price: '<i>On</i> request' }, labels: {} }} />
            </TreeRendering>
          </Router>
        </MetaContext.Provider>
      </ApiProvider>,
    )
    expect(html).toContain('>On request</strong>')
    expect(html).not.toContain('&lt;i&gt;')
  })
})

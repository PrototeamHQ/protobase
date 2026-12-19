import { QueryClient } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { createClient } from '@protobase/client'
import { Match, Page, Show, Switch, Text, type LayoutNode } from '@protobase/layout'
import type { ReaderValues } from '@protobase/schema'
import { ApiProvider } from '../../data/api-provider'
import { MetaContext } from '../../data/meta-context'
import type { MetaData } from '../../data/meta-data'
import { ToastProvider } from '../../toasts/toast-provider'
import { Router } from '../router'
import { PageParamsProvider } from './page-params'
import { RenderNode } from './render-node'

// A page's conditions read `@user.<name>` from what `/meta` says of the user, and read nothing for it.

const drawn = (tree: LayoutNode, reader: ReaderValues | undefined) => {
  const fetch = vi.fn<typeof globalThis.fetch>()
  const meta = { resources: {}, views: {}, permissions: {}, pages: {}, ...(reader && { reader }) } as unknown as MetaData
  const html = renderToStaticMarkup(
    <ApiProvider client={createClient({ fetch })} queryClient={new QueryClient()}>
      <MetaContext.Provider value={meta}>
        <Router initialUrl="/">
          <PageParamsProvider page="home" tree={tree} given={{}}>
            <ToastProvider>
              <RenderNode node={tree} at="" />
            </ToastProvider>
          </PageParamsProvider>
        </Router>
      </MetaContext.Provider>
    </ApiProvider>,
  )
  expect(fetch).not.toHaveBeenCalled()
  return html
}

const staff = { id: 'u-1', roles: ['staff'] }
const member = { id: 'u-2', roles: ['member'] }

describe('conditions on the user', () => {
  const tree = Page({
    title: 'Home',
    children: [
      Show({ when: '@user.roles:"staff"', fallback: 'Members only see this', children: Text({ children: 'Staff tools' }) }),
      Switch({ children: [Match({ when: '@user.id = "u-1"', children: Text({ children: 'Hello, first user' }) }), Match({ when: '@user.roles:"member"', children: Text({ children: 'Hello, member' }) })] }),
    ],
  })

  it('draws the branch each user gets', () => {
    expect(drawn(tree, staff)).toContain('Staff tools')
    expect(drawn(tree, staff)).toContain('Hello, first user')
    const html = drawn(tree, member)
    expect(html).toContain('Members only see this')
    expect(html).not.toContain('Staff tools')
    expect(html).toContain('Hello, member')
  })

  it('holds for nobody without what the session says', () => {
    const html = drawn(tree, undefined)
    expect(html).toContain('Members only see this')
    expect(html).not.toContain('Hello')
  })
})

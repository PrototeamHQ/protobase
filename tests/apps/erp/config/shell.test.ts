import documentRenderer from '@protobase/documents/server'
import { createAdmin } from '@protobase/server'
import { configExports } from '@protobase/server/config-exports'
import { describe, expect, it } from 'vitest'
import * as config from './index'
import { roles } from './roles'

describe('ERP sidebar, user menu and bottom bar', () => {
  const { resources, views, pages, documents, userMenu, bottomBars } = configExports(config)

  it('has recent groups that fit their resources', async () => {
    const grouped = views.map((view) => view.toModel()).filter((view) => view.nav?.recent)
    expect(grouped.map((view) => view.resource).sort()).toEqual(['invoices', 'orders'])
    // createAdmin refuses a group or a user menu entry that does not fit, before any request.
    await expect(createAdmin({ resources, views, documents, documentRenderers: [documentRenderer], pages, userMenu, db: {} as never, authenticate: () => { throw new Error('No requests in this test') } })).resolves.toHaveProperty('fetch', expect.any(Function))
  })

  it('moves the account pages into the user menu', () => {
    expect(userMenu?.toUserMenuModel().items.map((item) => (item.kind === 'resource' ? item.resource : item.kind === 'page' ? item.page : item.label))).toEqual(['organizations', 'accounts', 'Documentation', 'Support'])
  })

  it('gives the warehouse role a bottom bar that fits the resources and roles', async () => {
    expect(bottomBars.map((bar) => bar.toBottomBarModel())).toEqual([expect.objectContaining({ label: 'Warehouse', roles: ['warehouse'] })])
    await expect(createAdmin({ resources, views, documents, documentRenderers: [documentRenderer], bottomBars, db: {} as never, authenticate: () => { throw new Error('No requests in this test') }, options: { roles } })).resolves.toHaveProperty('fetch', expect.any(Function))
  })
})

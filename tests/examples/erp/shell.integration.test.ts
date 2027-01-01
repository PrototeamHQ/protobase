import documentRenderer from '@protobase/documents/server'
import { checkPages } from '@protobase/layout'
import { createAdmin } from '@protobase/server'
import { describe, expect, it } from 'vitest'
import { erp } from './composed'

const { resources, views, pages, documents, userMenu, bottomBars, roles } = erp
// createAdmin refuses a group or a user menu entry that does not fit, before any request.
const app = await createAdmin({ resources, views, documents, documentRenderers: [documentRenderer], pages, userMenu, db: {} as never, authenticate: () => { throw new Error('No requests in this test') } })

describe('ERP sidebar, user menu and bottom bar', () => {
  it('has recent groups that fit their resources', () => {
    const grouped = views.map((view) => view.toModel()).filter((view) => view.nav?.recent)
    expect(grouped.map((view) => view.resource).sort()).toEqual(['invoices', 'orders', 'quotes'])
    expect(app).toHaveProperty('fetch', expect.any(Function))
  })

  it('moves the account pages into the user menu', () => {
    expect(userMenu?.toUserMenuModel().items.map((item) => (item.kind === 'resource' ? item.resource : item.kind === 'page' ? item.page : item.label))).toEqual(['organizations', 'accounts', 'Documentation', 'Support'])
  })

  it('gives the warehouse role a bottom bar that fits the resources and roles', async () => {
    expect(bottomBars.map((bar) => bar.toBottomBarModel())).toEqual([expect.objectContaining({ label: 'Warehouse', roles: ['warehouse'] })])
    await expect(createAdmin({ resources, views, documents, documentRenderers: [documentRenderer], bottomBars, db: {} as never, authenticate: () => { throw new Error('No requests in this test') }, options: { roles } })).resolves.toHaveProperty('fetch', expect.any(Function))
  })
})

describe('ERP pages', () => {
  it('name only resources, fields, filters and actions the ERP has', () => {
    const models = Object.fromEntries(resources.map((source) => [source.toModel().name, source.toModel()]))
    const actions = (resource: string) => new Set(views.map((view) => view.toModel()).filter((view) => view.resource === resource).flatMap((view) => view.actions.map((action) => action.name)))
    expect(pages.map((entry) => entry.name)).toEqual(['accounts', 'account', 'overview'])
    expect(() => checkPages(pages.map((entry) => entry.toModel()), { models, actions })).not.toThrow()
  })
})

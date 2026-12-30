import { createAdmin } from '@protobase/server'
import { configExports } from '@protobase/server/config-exports'
import { describe, expect, it } from 'vitest'
import * as config from './index'

const { resources, views, pages, userMenu } = configExports(config)
// createAdmin refuses a group or a user menu entry that does not fit, before any request.
const app = await createAdmin({ resources, views, pages, userMenu, db: {} as never, authenticate: () => { throw new Error('No requests in this test') } })

describe('real estate sidebar and user menu', () => {
  it('has recent groups that fit their resources', () => {
    const grouped = views.map((view) => view.toModel()).filter((view) => view.nav?.recent)
    expect(grouped.map((view) => view.resource).sort()).toEqual(['tickets', 'units'])
    expect(app).toHaveProperty('fetch', expect.any(Function))
  })

  it('moves the account pages into the user menu', () => {
    expect(userMenu?.toUserMenuModel().items.map((item) => (item.kind === 'resource' ? item.resource : item.kind === 'page' ? item.page : item.label))).toEqual(['organizations', 'accounts', 'Documentation', 'Support'])
  })
})

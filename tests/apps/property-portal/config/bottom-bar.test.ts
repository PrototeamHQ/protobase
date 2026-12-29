import sharp from 'sharp'
import { createAdmin } from '@protobase/server'
import { configExports } from '@protobase/server/config-exports'
import { describe, expect, it } from 'vitest'
import * as config from './index'
import { roles } from './roles'
import removeFavorite from '../functions/remove-favorite'

describe('the portal mobile bottom bars', () => {
  const { resources, views, pages, bottomBars } = configExports(config)
  // The API functions the views' flows call, as the server loads them from functions/
  const functions = { 'remove-favorite': removeFavorite }

  it('gives members, admins and visitors home, listings, favorites and searches', () => {
    expect(bottomBars.map((bar) => bar.toBottomBarModel())).toEqual([
      expect.objectContaining({ label: 'Portal', roles: ['member', 'admin'], items: [
        { kind: 'page', page: 'home', label: 'Home' },
        { kind: 'resource', resource: 'listings', label: 'Listings' },
        { kind: 'resource', resource: 'favorites', label: 'Favorites', icon: 'heart' },
        { kind: 'resource', resource: 'saved_searches', label: 'Searches', icon: 'bookmark' },
      ] }),
      expect.objectContaining({ label: 'Browse', roles: ['anonymous'], items: [
        { kind: 'page', page: 'home', label: 'Home' },
        { kind: 'resource', resource: 'listings', label: 'Listings' },
        { kind: 'resource', resource: 'favorites', label: 'Favorites', icon: 'heart' },
        { kind: 'resource', resource: 'saved_searches', label: 'Searches', icon: 'bookmark' },
      ] }),
    ])
  })

  it('fits the resources, pages and roles', async () => {
    await expect(createAdmin({ resources, views, functions, pages, bottomBars, db: {} as never, files: { secret: 'config-test-secret', sharp }, authenticate: () => { throw new Error('No requests in this test') }, options: { roles } })).resolves.toHaveProperty('fetch', expect.any(Function))
  })
})

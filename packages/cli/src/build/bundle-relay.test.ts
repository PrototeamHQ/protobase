import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import type { MergedConfig } from '../config/merge-config'
import { bundleRealtime } from './bundle-relay'

const posts = resource('posts').table('posts').fields({ id: f.integer(), title: f.text() }).primaryKey((r) => r.id)

describe('bundleRealtime', () => {
  it("gives the relay's part of an app without sign-in that has a live resource, for its visitors, and none without one", async () => {
    const config = {} as MergedConfig
    expect(await bundleRealtime(config, { views: [], models: [posts.live().toModel()] })).toEqual({ open_channels: expect.anything() })
    expect(await bundleRealtime(config, { views: [], models: [posts.toModel()] })).toBeUndefined()
  })
})

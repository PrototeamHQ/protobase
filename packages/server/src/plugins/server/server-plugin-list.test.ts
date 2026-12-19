import { describe, expect, it } from 'vitest'
import { serverPluginOptions } from './server-plugin-list'

describe('serverPluginOptions', () => {
  it("lists the config's plugins, then those PROTOBASE_SERVER_PLUGINS adds, each once where first listed", () => {
    const env = { PROTOBASE_SERVER_PLUGINS: ' @acme/badges , /srv/plugins/guest-access.mjs,,@acme/review-tools ' }
    expect(serverPluginOptions([{ package: '@acme/review-tools', settings: { tone: 'green' } }], env)).toEqual([
      { package: '@acme/review-tools', settings: { tone: 'green' } },
      { package: '@acme/badges' },
      { package: '/srv/plugins/guest-access.mjs' },
    ])
    expect(serverPluginOptions(undefined, {})).toEqual([])
  })

  it('stops startup on an entry that is neither a package name nor an absolute path', () => {
    expect(() => serverPluginOptions(undefined, { PROTOBASE_SERVER_PLUGINS: './plugins/x.ts' })).toThrow('PROTOBASE_SERVER_PLUGINS names "./plugins/x.ts", which is neither a package name, such as @acme/badges, nor an absolute path to a module')
    expect(() => serverPluginOptions([{ package: 'https://example.com/x.js' }], {})).toThrow('serverPlugins names "https://example.com/x.js"')
  })
})

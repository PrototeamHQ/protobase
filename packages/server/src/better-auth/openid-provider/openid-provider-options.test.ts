import { describe, expect, it } from 'vitest'
import { resolveMcp } from '../mcp/mcp-plugins'
import { resolveOpenIdProvider } from './openid-provider-options'

describe('resolveOpenIdProvider', () => {
  it("names the person by their id unless the subject is the grant's", () => {
    expect(resolveOpenIdProvider(true, undefined).subject).toBe('user')
    expect(resolveOpenIdProvider({ subject: 'grant' }, undefined).subject).toBe('grant')
    expect(() => resolveOpenIdProvider({ subject: 'device' as never }, undefined)).toThrow('auth.openIdProvider.subject must be user, grant or address, not "device"')
  })

  it('shares one connect page with MCP and refuses conflicting paths', () => {
    const mcp = resolveMcp('https://app.example.org', { connectPage: '/connect' })
    expect(resolveOpenIdProvider(true, mcp).connectPage).toBe('/connect')
    expect(() => resolveOpenIdProvider({ connectPage: '/other' }, mcp)).toThrow('auth.openIdProvider.connectPage and auth.mcp.connectPage must name the same page')
  })

  it('declares no clients unless the config does', () => {
    expect(resolveOpenIdProvider(true, undefined).clients).toEqual([])
    expect(() => resolveOpenIdProvider({ clients: [{ clientId: 'web', name: 'Web', redirectUris: ['https://web.example.com/callback'], type: 'confidential' as never }] }, undefined)).toThrow('must be public')
  })
})

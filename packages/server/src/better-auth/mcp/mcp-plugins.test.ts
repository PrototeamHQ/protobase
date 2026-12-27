import { describe, expect, it } from 'vitest'
import { resolveMcp } from './mcp-plugins'

describe('the MCP options', () => {
  it('default to /api/mcp and /-/connect on the origin of baseURL', () => {
    expect(resolveMcp('https://admin.example.com/', true)).toMatchObject({ path: '/api/mcp', connectPage: '/-/connect', resource: 'https://admin.example.com/api/mcp' })
  })

  it('take another path and connect page', () => {
    expect(resolveMcp('https://admin.example.com', { path: '/mcp', connectPage: '/connect' })).toMatchObject({ resource: 'https://admin.example.com/mcp', connectPage: '/connect' })
  })

  it('refuse a path that would make the resource the issuer', () => {
    for (const path of ['', '/', 'api/mcp']) expect(() => resolveMcp('https://admin.example.com', { path })).toThrow(/must be a path below the app's origin/)
  })

  it('refuse a connect page elsewhere', () => {
    expect(() => resolveMcp('https://admin.example.com', { connectPage: 'https://evil.example/connect' })).toThrow(/must be a path on the app's origin/)
  })
})

describe('additional MCP addresses', () => {
  const origin = 'https://app.example.com'
  const primary = `${origin}/api/mcp`
  const alternate = 'https://tools.example.com/mcp'
  const tools = 'https://tools.example.com:8443/tools'
  const resolve = (...additionalUrls: string[]) => resolveMcp(origin, { additionalUrls })

  it('keeps the original endpoint and accepts any number of exact hosts and paths', () => {
    expect(resolveMcp(origin, true).resources).toEqual([primary])
    expect(resolveMcp(`${origin}/`, { additionalUrls: [alternate] }).issuer).toBe(origin)
    const mcp = resolve(alternate, tools, `${origin}/tools`, 'https://other.example.com/one/two')
    expect(mcp.resources).toEqual([primary, alternate, tools, `${origin}/tools`, 'https://other.example.com/one/two'])
    for (const address of mcp.resources) expect(mcp.endpoint(new URL(address))).toBe(address)
    expect(mcp.endpoint(new URL('https://tools.example.com/tools'))).toBeUndefined()
    expect(mcp.endpoint(new URL(`${tools}/`))).toBeUndefined()
    expect(mcp.endpoint(new URL('http://tools.example.com:8443/tools'))).toBe(tools)
  })

  it('rejects repeated resources, issuer aliases and wildcard paths on the primary endpoint', () => {
    expect(() => resolve(`${origin}/api/auth/oauth2/token`)).toThrow('reserves')
    expect(() => resolve(`${origin}/.well-known/oauth-protected-resource/api/mcp`)).toThrow('reserves')
    expect(() => resolveMcp(origin, { path: '/tools/*' })).toThrow('mcp.path')
    expect(() => resolveMcp(origin, { path: '/tools', additionalUrls: [`${origin}/tools`] })).toThrow('List each address once')
    expect(() => resolveMcp(`${origin}/tools`, { path: '/tools' })).toThrow('sign-in URL')
  })

  it.each(['/api', '/api/jobs/drain', '/api/auth/sign-in/email', '/api/realtime/socket', '/.well-known', '/.well-known/webauthn', '/health', '/health/probe', '/assets/style.css', '/frames', '/release.json', '/favicon.ico', '/protobase.sw.js', '/%61pi/auth'])('reserves %s on every host', (path) => {
    for (const host of [origin, 'https://other.example.com']) expect(() => resolve(host + path)).toThrow('reserves')
  })

  const secondary = 'https://other.example.com:8443'
  const dedicated = 'https://other.example.com'
  const connectPage = '/access/connect'
  it.each(['/', '/-/sign-in', '/-/sign-in/step', '/-/connect', '/-/connect/step', connectPage, `${connectPage}/step`, '/access/%63onnect'])('protects the browser page %s only on hosts that serve the app', (path) => {
    const primary = () => resolveMcp(origin, { path, connectPage }, [secondary])
    expect(primary).toThrow(`auth.mcp.path cannot use ${origin}${path}`)
    for (const [host, setting] of [[origin, 'url'], [secondary, 'auth.origins']] as const) {
      const address = host + path
      const additional = () => resolveMcp(origin, { connectPage, additionalUrls: [address] }, [secondary])
      expect(additional).toThrow(`auth.mcp.additionalUrls cannot use ${address}`)
      expect(additional).toThrow(setting)
    }
    const address = dedicated + path
    const mcp = resolveMcp(origin, { connectPage, additionalUrls: [address] }, [secondary])
    expect(mcp.endpoint(new URL(address))).toBe(address)
  })

  it('keeps the defaults with other app origins and allows the same page paths on a dedicated host', () => {
    expect(resolveMcp(origin, true, [secondary])).toMatchObject({ path: '/api/mcp', connectPage: '/-/connect', resources: [primary] })
    const additionalUrls = [dedicated, `${dedicated}/-/sign-in`, `${dedicated}/-/connect`]
    expect(resolveMcp(origin, { additionalUrls }, [secondary]).resources).toEqual([primary, ...additionalUrls])
    expect(() => resolveMcp(origin, { path: connectPage, connectPage })).toThrow(`auth.mcp.path cannot use ${origin}${connectPage} because auth.mcp.connectPage reserves ${connectPage}`)
    expect(() => resolveMcp(origin, { additionalUrls: [secondary] }, [secondary])).toThrow('auth.origins')
  })

  it('reserves the configured connect page and its children only on the app host', () => {
    const resolvePage = (address: string) => resolveMcp(origin, { connectPage, additionalUrls: [address] })
    for (const address of [`${origin}/access/connect`, `${origin}/access/connect/step`, `${origin}/access/%63onnect`]) {
      expect(() => resolvePage(address)).toThrow(`${address} because auth.mcp.connectPage reserves ${connectPage}`)
    }
    for (const address of [`${origin}/access/connected`, 'https://other.example.com/access/connect', 'https://app.example.com:8443/access/connect/step']) {
      expect(resolvePage(address).endpoint(new URL(address))).toBe(address)
    }
  })

  it('accepts a bare origin and distinct path segments, but no trailing slash on a path', () => {
    for (const root of ['https://other.example.com', 'https://other.example.com/']) {
      const mcp = resolve(root, `${origin}/apiary`, `${origin}/healthy`)
      expect(mcp.endpoint(new URL(root))).toBe(root)
      expect(mcp.discovery(new URL('/.well-known/oauth-protected-resource', root))).toBe(root)
    }
    expect(() => resolve(`${tools}/`)).toThrow('trailing slash')
  })

  it('serves a root fallback only on a host with one resource', () => {
    const mcp = resolve(alternate, `${origin}/tools`)
    const root = '/.well-known/oauth-protected-resource'
    expect(mcp.discovery(new URL(root, origin))).toBeNull()
    expect(mcp.discovery(new URL(root, alternate))).toBe(alternate)
    expect(mcp.discovery(new URL(root, 'https://elsewhere.example.com'))).toBeUndefined()
    expect(mcp.discovery(new URL(`${root}/tools`, alternate))).toBeUndefined()
  })

  it.each(['', '/tools', 'not a URL', 'http://localhost/tools', 'https://*.example.com/tools', 'https://app.example.com/t*', 'https://a:b@example.com/tools', `${tools}?`, `${tools}#`, `${tools}/../x`, `${tools}/%xx`, `${tools}/%ff`, `${origin}/api%2Fauth`, `${origin}//health`, origin, null])('refuses %s', (value) => {
    expect(() => resolve(value as string)).toThrow('auth.mcp.additionalUrls')
  })

  it('rejects a non-list, repeated URLs and conflicting discovery paths', () => {
    expect(() => resolveMcp(origin, { additionalUrls: tools as never })).toThrow('must be a list')
    for (const urls of [[primary], [tools, tools], [tools, `${tools}/`]]) expect(() => resolve(...urls)).toThrow('List each address once')
  })
})

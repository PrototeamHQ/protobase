import { describe, expect, it } from 'vitest'
import { deviceTokenSeconds, requireScope, signedStanding } from './access-tokens'
import { hostClientId } from './host-client'
import { clockToleranceSeconds, signInTokenProblem } from './sign-in-token'

const app = 'https://app.example.com'
const device = { issuer: 'https://identity.example.com', clientId: app }
const iat = Math.floor(Date.now() / 1000)
const identity = { iss: device.issuer, aud: app, sub: 'connection', email: 'person@example.com', sid: 'session', iat, exp: iat + deviceTokenSeconds }
const { email, ...binding } = identity
const access = { ...binding, scope: 'mcp', standing: 'device' }

describe('named host clients', () => {
  const host = { aud: app, sub: 'person', standing: 'host', rev: 0, iat, exp: iat + 60 }

  it('keeps the name in its own namespace, even for names that look like other ids', () => {
    for (const name of ['Import script', 'device:one', 'personal-access-token:one', 'host-token:one', 'https://client.example.com']) {
      const client_id = hostClientId(name)
      expect(client_id).toBe(`host-client:${name}`)
      expect(signedStanding({ ...host, client_id }, 'JWT', app)).toBe('host')
      expect(() => signedStanding({ ...host, client_id, standing: 'session', sid: 's1' }, 'JWT', app)).toThrow('invalid')
      expect(() => signedStanding({ ...host, client_id, standing: 'grant' }, 'at+jwt', app)).toThrow('invalid')
      expect(() => signedStanding({ ...host, client_id: name }, 'JWT', app)).toThrow('invalid')
    }
  })

  it('refuses empty, overlong and multiline names', () => {
    expect(hostClientId('x'.repeat(100))).toBe(`host-client:${'x'.repeat(100)}`)
    for (const name of ['', '  ', 'x'.repeat(101), 'one\ntwo']) {
      expect(() => hostClientId(name)).toThrow('client name')
      expect(() => signedStanding({ ...host, client_id: `host-client:${name}` }, 'JWT', app)).toThrow('invalid')
    }
  })
})

describe('signed device standing', () => {
  it('only accepts an access token under the explicitly trusted device issuer', () => {
    expect(signedStanding(access, 'at+jwt', app, device)).toBe('device')
    expect(signedStanding({ ...access, iat: iat + 10 }, 'at+jwt', app, device)).toBe('device')
    expect(() => signedStanding(access, 'at+jwt', app)).toThrow('invalid')
    expect(signInTokenProblem(access, app)).toBe('it is an access token')
    expect(signInTokenProblem(identity, app)).toBeUndefined()
    expect(() => signedStanding(identity, 'JWT', app, device)).toThrow('invalid')
    const request = new Request(app)
    expect(() => requireScope([access.scope], 'api', request)).toThrow(expect.objectContaining({ status: 403 }))
    expect(() => requireScope([access.scope], 'mcp', request)).not.toThrow()
  })

  it.each([
    ['another issuer', { iss: app }],
    ['another app', { aud: device.issuer }],
    ['multiple audiences', { aud: [app, device.issuer] }],
    ['a missing subject', { sub: '' }],
    ['a missing session', { sid: null }],
    ['a future issue time beyond clock tolerance', { iat: iat + clockToleranceSeconds + 15 }],
    ['a long lifetime', { exp: iat + deviceTokenSeconds + 1 }],
    ['a reversed lifetime', { exp: iat - 1 }],
    ['a browser session', { standing: 'session' }],
    ['a host token', { standing: 'host', sid: undefined, rev: 1 }],
    ['a client grant', { standing: 'grant', client_id: 'client' }],
    ['a client on the device', { client_id: 'client' }],
    ['missing scope', { scope: undefined }],
    ['API scope', { scope: 'api' }],
    ['more than MCP scope', { scope: 'api mcp' }],
  ])('refuses %s', (_, changes) => {
    expect(() => signedStanding({ ...access, ...changes }, 'at+jwt', app, device)).toThrow('invalid')
  })

  it.each([undefined, 'JWT', 'logout+jwt'])('refuses a header type of %s', (typ) => {
    expect(() => signedStanding(access, typ, app, device)).toThrow('invalid')
  })
})

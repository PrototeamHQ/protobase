import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose'
import { describe, expect, it, vi } from 'vitest'
import { jwtVerifier } from '../../auth/jwt'
import { mcpDeviceType } from '../../auth/mcp-device-type'
import { verifyLogoutToken } from '../logout-token'
import { resolveMcp } from '../mcp/mcp-plugins'
import { idTokenUser } from '../platform-sign-in'
import { verifySignInToken } from '../sign-in-token'
import { deviceRequest, digest, verifyDeviceProof, type DeviceRequest } from './proof'

const issuer = 'https://identity.example.com'
const endpoint = 'https://app.example.com/api/mcp/device'
const target = { workspace: 'main', endpoint }
const request = { operation: 'call', provider: 'oidc', tool: 'get_record', arguments: { key: 7, resource: 'posts' } } as const
const { privateKey, publicKey } = await generateKeyPair('EdDSA')
const jwks = createLocalJWKSet({ keys: [{ ...await exportJWK(publicKey), alg: 'EdDSA', kid: 'one' }] })
const verification = { issuer, jwks, audience: endpoint }
const now = Math.floor(Date.now() / 1000)
const claims = {
  iss: issuer, aud: endpoint, iat: now, exp: now + 60, jti: 'nonce', sub: 'mcp:' + digest('grant'), person: 'reference',
  workspace: 'main', client: 'client', sid: 'origin-session', deadline: now + 120, operation: 'call', tool: request.tool, purpose: 'mcp-device', digest: digest(request),
}
const sign = (payload: JWTPayload, typ = mcpDeviceType) => new SignJWT(payload).setProtectedHeader({ alg: 'EdDSA', kid: 'one', typ }).sign(privateKey)
const check = (token: string, input: DeviceRequest = request) => verifyDeviceProof(token, verification, target, input, { claim: vi.fn() })

describe('separate validation even with the same issuer, keys and audience', () => {
  const ordinary = { iss: issuer, aud: endpoint, sub: 'person', email: 'reader@example.com', email_verified: true, iat: now, exp: now + 60 }
  const enrollment = { provider: 'oidc', operation: 'enroll' } as const
  const { tool: _, ...common } = claims
  const proof = { ...common, operation: 'enroll', digest: digest(enrollment), email: ordinary.email, email_verified: true }
  it.each([
    ['ID', 'JWT', ordinary],
    ['access', 'at+jwt', { ...ordinary, client_id: 'client', scope: 'mcp' }],
    ['logout', 'logout+jwt', { ...ordinary, sid: 'session' }],
    ['device claims in an ID token', 'JWT', proof],
    ['ordinary claims with a device header', mcpDeviceType, ordinary],
  ] as const)('rejects %s at the device endpoint', async (_, typ, payload) => {
    expect(await check(await sign(payload, typ), enrollment)).toBeUndefined()
  })

  it('accepts enrollment only on its own path', async () => {
    const token = await sign(proof)
    expect((await check(token, enrollment))?.proof).toEqual(proof)
    expect(await verifySignInToken(token, verification, endpoint)).toBeUndefined()
    expect(idTokenUser(token, issuer)).toBeNull()
    expect(await verifyLogoutToken(token, verification, endpoint)).toBeUndefined()
    for (const typ of [undefined, 'at+jwt']) {
      await expect(jwtVerifier({ issuer, audience: endpoint, keys: jwks, typ })(token)).rejects.toMatchObject({ status: 401 })
    }
    expect(await verifySignInToken(await sign(ordinary, 'JWT'), verification, endpoint)).toEqual(ordinary)
  })

  it.each([
    { email: undefined }, { email_verified: false }, { email_verified: undefined }, { purpose: 'login' }, { sub: 'phone' },
  ])('requires enrollment identity and purpose %j', async (changes) => {
    expect(await check(await sign({ ...proof, ...changes }, mcpDeviceType), enrollment)).toBeUndefined()
  })
})

describe('device proof binding', () => {
  it.each([
    { iss: 'https://other.example.com' }, { aud: [endpoint] }, { aud: new URL(endpoint).origin }, { aud: endpoint + '/' },
    { workspace: 'other' }, { sid: '' }, { person: '' }, { jti: '' }, { client: '' }, { operation: 'list' },
    { iat: now + 30 }, { exp: now + 61 }, { iat: now - 60, exp: now }, { deadline: now + 20 },
    { digest: 'other' }, { tool: undefined }, { tool: 'update_record' }, { role: 'admin' }, { email: 'reader@example.com' }, { device_name: 'device' },
  ])('refuses %j', async (changes) => {
    expect(await check(await sign({ ...claims, ...changes }))).toBeUndefined()
  })

  it('binds provider, tool, organization and arguments while accepting reordered object keys', async () => {
    const token = await sign(claims)
    const claim = vi.fn(async () => true)
    const valid = await verifyDeviceProof(token, verification, target, { ...request, arguments: { resource: 'posts', key: 7 } }, { claim })
    expect(await valid!.consume()).toBe(true)
    expect(claim).toHaveBeenCalledExactlyOnceWith(digest([mcpDeviceType, issuer, claims.jti]), claims.exp * 1000)
    for (const changes of [{ provider: 'other' }, { tool: 'delete_record' }, { organization: 'other' }, { arguments: { key: '7', resource: 'posts' } }]) {
      expect(await check(token, { ...request, ...changes })).toBeUndefined()
    }
  })

  it('admits only one command and accepts neither approvals nor second-step answers in it', () => {
    for (const input of [[request], { ...request, approved: true }, { ...request, inputResponses: {} }, { ...request, code: '123456' }, { ...request, operation: 'enroll' }, { operation: 'complete', provider: 'oidc' }]) {
      expect(deviceRequest.safeParse(input).success).toBe(false)
    }
  })

  it('requires explicit provider and workspace settings', () => {
    expect(resolveMcp(endpoint, true).devices).toBeUndefined()
    for (const devices of [{ workspace: '', providers: ['oidc'] }, { workspace: 'main', providers: [] }]) {
      expect(() => resolveMcp(endpoint, { devices })).toThrow(/workspace and device providers/)
    }
  })
})

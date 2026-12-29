import { describe, expect, it } from 'vitest'
import { resolveMcp } from '../mcp/mcp-plugins'
import { declaredClientRecord } from '../openid-provider/declared-client-discovery'
import { resolveOpenIdProvider, tokenExchangeGrant } from '../openid-provider/openid-provider-options'
import { allowsGrant, clientPolicies, type Client } from './client-policy'
import { registrationWriter, registrationSource } from './client-store'
import { authorizationScope, grantPolicy, registeredClients } from './grant-policy'

const phone = { clientId: 'native', name: 'Native', type: 'public' as const, redirectUris: ['com.example:/login'], exchange: true }
const basic = { ...phone, clientId: 'basic', exchange: false, redirectUris: ['https://basic.example.org/cb'] }
const openId = resolveOpenIdProvider({ clients: [phone, basic], audiences: ['https://*.example.app'] }, undefined)
const mcp = resolveMcp('https://auth.example.org', true)
// Exercise all sources against the same issuer.
const policies = clientPolicies({ openId, mcp })
const { resolve } = policies
const callback = 'https://client.example.org/cb'
const code = 'authorization_code'
const refresh = 'refresh_token'
const offline = 'offline_access'
const operator = { clientId: 'registered', clientDiscoveryId: 'operator', redirectUris: [callback], grantTypes: [code], scopes: ['openid', 'email', 'profile'] }
const dynamic = { clientId: 'generated', clientDiscoveryId: 'dynamic', redirectUris: [callback], grantTypes: [code], scopes: ['mcp', offline] }
const document = { ...dynamic, clientId: 'https://client.example.org/client.json', clientDiscoveryId: 'cimd' }
const cases: { kind: string; client: Client; identity: boolean; exchange: boolean; refresh: boolean }[] = [
  { kind: 'declared', client: declaredClientRecord(phone), identity: true, exchange: true, refresh: true },
  { kind: 'declared without exchange', client: declaredClientRecord(basic), identity: true, exchange: false, refresh: false },
  { kind: 'operator', client: operator, identity: true, exchange: false, refresh: false },
  { kind: 'operator with exchange', client: { ...operator, grantTypes: [code, refresh, tokenExchangeGrant], scopes: [...operator.scopes, offline] }, identity: true, exchange: true, refresh: true },
  { kind: 'dynamic public', client: { ...dynamic, tokenEndpointAuthMethod: 'none' }, identity: false, exchange: false, refresh: true },
  { kind: 'dynamic confidential', client: { ...dynamic, tokenEndpointAuthMethod: 'client_secret_basic' }, identity: false, exchange: false, refresh: true },
  { kind: 'metadata document', client: document, identity: false, exchange: false, refresh: true },
]

describe.each(cases)('$kind', ({ client, identity, exchange, refresh: renew }) => {
  const scopes = identity ? ['openid', 'email', 'profile'] : ['mcp']
  const resources = identity ? [] : [mcp.resource]
  const extra = identity ? 'mcp' : 'openid'

  it('takes its source from the writer and ignores names, metadata and type at lookup', () => {
    const source = client.clientDiscoveryId
    const writer = () => registrationSource(source === 'dynamic' ? '/oauth2/register' : undefined)
    expect(registrationWriter.run(source!, writer)).toBe(source)
    const claims = { name: phone.name, type: 'public', metadata: { protobase_operator_client: true, clientDiscoveryId: 'operator' } }
    const policy = resolve({ ...claims, ...client })!
    expect(policy.identity).toBe(identity)
    expect(policy.resources).toEqual(resources)
    expect(policy.scopes).toEqual(renew ? [...scopes, offline] : scopes)
    expect(resolve({ ...client, disabled: true })).toBeUndefined()
    expect(resolve({ ...client, clientDiscoveryId: null, ...claims })).toBeUndefined()
    expect(resolve({ ...client, clientDiscoveryId: 'unknown' })).toBeUndefined()
  })

  it('permits document replacement only for a document with the same owner', async () => {
    const discovery = grantPolicy(policies).discovery(registeredClients('cimd'))
    const result = await discovery.resolve({} as never, client.clientId, client as never)
    if (client.clientDiscoveryId === 'cimd') expect(result).toMatchObject({ clientDiscoveryId: 'cimd', scopes: ['mcp', offline] })
    else expect(result).toBeNull()
  })

  it('uses the configuration or the minimum when the stored scope and grant lists are absent or empty', () => {
    for (const empty of [null, [], undefined]) {
      const current = resolve({ ...client, scopes: empty, grantTypes: empty })!
      const declared = client.clientDiscoveryId === 'app-config'
      expect(current.scopes).toEqual(declared ? client.scopes : [identity ? 'openid' : 'mcp'])
      expect(current.grantTypes).toEqual(declared ? client.grantTypes : [code])
    }
  })

  it('applies authorization defaults only within the registration, preserving narrower consent', () => {
    const policy = resolve(client)!
    expect(authorizationScope(policy, undefined, resources, true)).toBe(policy.scopes.join(' '))
    expect(authorizationScope(policy, scopes.join(' '), resources, true)).toBe(identity ? scopes.join(' ') : 'mcp offline_access')
    expect(authorizationScope(policy, scopes.join(' '), resources, false)).toBe(scopes.join(' '))
    expect(authorizationScope(policy, [...scopes, extra].join(' '), resources, true)).toBeUndefined()
    expect(authorizationScope(policy, '', resources, true)).toBeUndefined()
    expect(authorizationScope(policy, undefined, ['https://other.example.org'], true)).toBeUndefined()
    const minimal = resolve({ ...client, scopes: [], grantTypes: [] })!
    expect(authorizationScope(minimal, undefined, resources, true)).toBe(minimal.scopes.join(' '))
  })

  it('bounds code redemption, refresh and exchange by the current registration', () => {
    const policy = resolve(client)!
    expect(allowsGrant(policy, code, scopes, resources)).toBe(true)
    expect(allowsGrant(policy, refresh, [...scopes, offline], resources)).toBe(renew)
    expect(allowsGrant(policy, tokenExchangeGrant, scopes, resources)).toBe(exchange)
    for (const grant of [code, refresh, tokenExchangeGrant, 'client_credentials']) {
      expect(allowsGrant(policy, grant, [...scopes, extra], resources)).toBe(false)
      expect(allowsGrant(policy, grant, [], resources)).toBe(false)
      expect(allowsGrant(policy, grant, scopes, ['https://other.example.org'])).toBe(false)
      expect(allowsGrant(policy, grant, scopes, [mcp.resource, mcp.resource])).toBe(false)
      if (!identity) expect(allowsGrant(policy, grant, scopes, [])).toBe(false)
    }
    expect(allowsGrant(policy, tokenExchangeGrant, ['email'], [])).toBe(false)
  })
})

describe('registration ownership', () => {
  it('reserves named host clients outside OAuth', () => {
    expect(resolve({ ...dynamic, clientId: 'host-client:Import script' })).toBeUndefined()
    expect(resolve({ ...operator, clientId: 'host-client:Import script' })).toBeUndefined()
  })

  it.each([operator, dynamic, document])('reserves configured ids and redirects for the declared client ($clientDiscoveryId)', (client) => {
    expect(resolve({ ...client, clientId: phone.clientId })).toBeUndefined()
    expect(resolve({ ...client, redirectUris: phone.redirectUris })).toBeUndefined()
    expect(resolve({ ...client, clientId: 'https://shop.example.app/client' })).toBeUndefined()
    expect(resolve({ ...client, redirectUris: ['https://shop.example.app/cb'] })).toBeUndefined()
  })

  it.each([dynamic, document])('keeps only supported grants and requires code ($clientDiscoveryId)', (client) => {
    const extra = [tokenExchangeGrant, 'client_credentials', 'urn:ietf:params:oauth:grant-type:jwt-bearer']
    expect(resolve({ ...client, grantTypes: [code, refresh, ...extra] })!.grantTypes).toEqual([code, refresh])
    expect(resolve({ ...client, scopes: ['mcp'], grantTypes: [code, ...extra] })!.grantTypes).toEqual([code])
    expect(resolve({ ...client, grantTypes: [refresh, ...extra] })).toBeUndefined()
    expect(resolve({ ...client, grantTypes: extra })).toBeUndefined()
  })

  it('still rejects unsupported grants on operator registrations', () => {
    expect(resolve({ ...operator, grantTypes: [code, 'client_credentials'] })).toBeUndefined()
  })

  it('accepts a key set URL only for a same-origin signed document client on the combined issuer', () => {
    const signed = { tokenEndpointAuthMethod: 'private_key_jwt', jwksUri: 'https://client.example.org/keys' }
    expect(resolve({ ...document, ...signed })).toEqual(resolve(document))
    expect(resolve({ ...dynamic, ...signed })).toBeUndefined()
    for (const jwksUri of ['https://other.example.org/keys', 'https://client.example.org:8443/keys', 'http://client.example.org/keys', 'invalid']) {
      expect(resolve({ ...document, ...signed, jwksUri })).toBeUndefined()
    }
  })

  it.each([dynamic, document])('rejects extra scopes and consent bypass on creation or refresh ($clientDiscoveryId)', (client) => {
    expect(resolve({ ...client, scopes: [...client.scopes, 'openid'] })).toBeUndefined()
    expect(resolve({ ...client, skipConsent: true })).toBeUndefined()
    expect(resolve({ ...client, jwksUri: 'https://client.example.org/keys' })).toBeUndefined()
    expect(resolve({ ...client, responseTypes: ['code', 'id_token'] })).toBeUndefined()
    expect(resolve({ ...client, requirePKCE: false })).toBeUndefined()
    expect(clientPolicies({ openId }).resolve(client)).toBeUndefined()
  })

  it('never promotes a self-registration and never serves a removed or foreign client', () => {
    expect(registrationWriter.run('app-config', () => registrationSource('/oauth2/register'))).toBe('dynamic')
    expect(registrationWriter.run('operator', () => registrationSource('/oauth2/register'))).toBe('dynamic')
    expect(registrationSource(undefined)).toBeNull()
    expect(resolve({ ...declaredClientRecord(phone), clientId: 'removed' })).toBeUndefined()
    expect(clientPolicies({ mcp }).resolve(operator)).toBeUndefined()
    expect(clientPolicies({ mcp }).resolve(declaredClientRecord(phone))).toBeUndefined()
  })
})

describe('resource scopes', () => {
  const api = { resource: 'https://auth.example.org/api' }
  const alternate = 'https://tools.example.org/mcp'
  const both = clientPolicies({ mcp: resolveMcp('https://auth.example.org', { additionalUrls: [alternate] }), api })
  const policy = both.resolve({ ...dynamic, scopes: ['api', 'mcp', offline] })!

  it.each([[api.resource, 'api', 'mcp'], [mcp.resource, 'mcp', 'api'], [alternate, 'mcp', 'api']] as const)('limits %s to its own scope', (resource, scope, other) => {
    expect(authorizationScope(policy, undefined, [resource], true)).toBe(`${scope} offline_access`)
    expect(authorizationScope(policy, scope, [resource], false)).toBe(scope)
    for (const grant of [code, refresh]) {
      expect(allowsGrant(policy, grant, [scope], [resource])).toBe(true)
      for (const requested of [[other], [scope, other], [offline], ['openid'], [scope, 'openid']]) {
        expect(allowsGrant(policy, grant, requested, [resource])).toBe(false)
        expect(authorizationScope(policy, requested.join(' '), [resource], true)).toBeUndefined()
      }
    }
  })

  it.each([dynamic, document])('keeps only the available scopes of a $clientDiscoveryId registration when the API is off', (client) => {
    const current = clientPolicies({ mcp })
    const narrowed = current.resolve({ ...client, scopes: ['api', 'mcp', offline] })!
    expect(narrowed.scopes).toEqual(['mcp', offline])
    expect(narrowed.resources).toEqual([mcp.resource])
    expect(current.resolve({ ...client, scopes: ['api', offline] })).toBeUndefined()
    expect(current.resolve({ ...client, scopes: ['api', 'mcp'] })!.scopes).toEqual(['mcp'])
    for (const grant of [code, refresh]) {
      expect(allowsGrant(narrowed, grant, ['mcp', offline], [mcp.resource])).toBe(true)
      expect(allowsGrant(narrowed, grant, ['api', offline], [api.resource])).toBe(false)
      expect(allowsGrant(narrowed, grant, ['api', 'mcp'], [mcp.resource])).toBe(false)
    }
  })

  it('only defaults to scopes the client holds and the server offers', () => {
    const apiOnly = { ...dynamic, scopes: ['api'] }
    const policy = both.resolve(apiOnly)!
    expect(authorizationScope(policy, undefined, [api.resource], true)).toBe('api')
    expect(authorizationScope(policy, undefined, [mcp.resource], true)).toBeUndefined()
    expect(authorizationScope(both.resolve(dynamic)!, undefined, [api.resource], true)).toBeUndefined()
    expect(clientPolicies({ mcp }).resolve(apiOnly)).toBeUndefined()
  })
})

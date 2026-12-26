import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { tryGetCurrentAuthEndpointContext } from '@better-auth/core/context'
import type { BetterAuthPlugin, DBAdapter } from 'better-auth'
import { APIError } from 'better-auth/api'
import { declaredClientsSource } from '../openid-provider/declared-clients'
import { documentSource, dynamicSource, operatorSource, type Client, type ClientPolicies } from './client-policy'

type Adapter = Omit<DBAdapter, 'transaction'>
type Refresh = { clientId: string; scopes: string[]; resources?: string[] | null }

// Changing who can receive a code or redeem it requires a new Allow, even at the same document URL.
const binding = (client: Client & { jwks?: unknown; jwksUri?: string; dpopBoundAccessTokens?: boolean }) =>
  [client.redirectUris, client.tokenEndpointAuthMethod, client.jwks, client.jwksUri, client.dpopBoundAccessTokens]

export const clientBinding = (client: Client) => createHash('sha256').update(JSON.stringify(binding(client))).digest('base64url')

const refused = () => new APIError('BAD_REQUEST', { error: 'invalid_client_metadata', error_description: 'Client registration is outside the allowed policy.' })

// A writer marks only its own call into the provider. The provider owns the dynamic endpoint outright.
export const registrationWriter = new AsyncLocalStorage<string>()

export const registrationSource = (path: string | undefined) => {
  if (path === '/oauth2/register') return dynamicSource
  const writer = registrationWriter.getStore()
  if (writer === declaredClientsSource || writer === documentSource || writer === operatorSource) return writer
  return null
}

/**
 * The provider writes registrations through the transaction adapter, bypassing database hooks. Stamp its insert
 * here so the source and resource links commit together. Both discovery writers condition replacements on the
 * same id and source. No other endpoint can change a registration.
 */
export const clientStore = (policies: ClientPolicies, checkRefresh: (row: Refresh) => void) =>
  ({
    id: 'protobase-oauth-client-store',
    init: (ctx) => {
      const isModel = (model: string, key: string) => model === key || model === ctx.tables[key]?.modelName
      const checked = (client: Client) => {
        if (!policies.resolve(client)) throw refused()
      }
      const guard = <A extends Adapter>(adapter: A): A => ({
        ...adapter,
        create: async (input) => {
          if (!isModel(input.model, 'oauthClient')) return adapter.create(input)
          const client = input.data as unknown as Client
          const clientDiscoveryId = registrationSource(tryGetCurrentAuthEndpointContext()?.path)
          const data = { ...client, clientDiscoveryId }
          if (clientDiscoveryId) checked(data)
          return adapter.create({ ...input, data })
        },
        update: async (input) => {
          if (!isModel(input.model, 'oauthClient')) return adapter.update(input)
          const client = input.update as Client
          const source = client.clientDiscoveryId
          if (source !== registrationWriter.getStore() || (source !== declaredClientsSource && source !== documentSource)) throw refused()
          if (!input.where.some(({ field, value }) => field === 'clientDiscoveryId' && value === source)) throw refused()
          if (!input.where.some(({ field, value }) => field === 'clientId' && value === client.clientId)) throw refused()
          checked(client)
          if (source !== documentSource) return adapter.update(input)
          const previous = await adapter.findOne<Client>({ model: input.model, where: input.where })
          const updated = await adapter.update(input)
          if (previous && updated && !isDeepStrictEqual(binding(previous), binding(updated as Client))) {
            const where = [{ field: 'clientId', value: client.clientId }]
            for (const model of ['oauthConsent', 'oauthAccessToken', 'oauthRefreshToken']) await adapter.deleteMany({ model, where })
          }
          return updated
        },
        updateMany: async (input) => {
          if (isModel(input.model, 'oauthClient')) throw refused()
          return adapter.updateMany(input)
        },
        findOne: async (input) => {
          const row = await adapter.findOne(input)
          if (!row) return row
          // The provider would use an unowned client directly, without calling any discovery.
          if (isModel(input.model, 'oauthClient') && !(row as Client).clientDiscoveryId) return { ...row, disabled: true, redirectUris: [] }
          if (isModel(input.model, 'oauthRefreshToken')) checkRefresh(row as Refresh)
          return row
        },
      })
      const adapter = ctx.adapter
      const guarded: DBAdapter = { ...guard(adapter), transaction: (callback) => adapter.transaction((trx) => callback(guard(trx))) }
      return { context: { adapter: guarded } }
    },
  }) satisfies BetterAuthPlugin

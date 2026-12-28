import { getOAuthProviderState } from '@better-auth/oauth-provider'
import { connectParams } from '@protobase/schema'
import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { tokenRequestClientId } from '../openid-provider/operator-clients'
import { allowsGrant, documentSource, matchesResource, type Client, type ClientPolicies } from './client-policy'
import { clientBinding } from './client-store'

const invalidRequest = () => new APIError('BAD_REQUEST', { error: 'invalid_request', error_description: 'Ambiguous OAuth request.' })

const single = (params: URLSearchParams) => {
  for (const name of params.keys()) if (params.getAll(name).length > 1) throw invalidRequest()
}

/** Runs after the provider has verified any signed query, including on continue and consent. */
export const requestPolicy = ({ external, resolve, combined, connectPageSection }: ClientPolicies) =>
  ({
    id: 'protobase-oauth-request-policy',
    hooks: {
      before: [{
        matcher: ({ path }) => !!path && ['/oauth2/authorize', '/oauth2/continue', '/oauth2/consent', '/oauth2/token'].includes(path),
        handler: createAuthMiddleware(async (ctx) => {
          const body = ctx.body ?? {}
          const request = ctx.request
          if (request) {
            const query = new URL(request.url).searchParams
            single(query)
            if (request.method === 'POST' && query.size) throw invalidRequest()
            if (request.headers.get('content-type')?.includes('application/x-www-form-urlencoded')) single(new URLSearchParams(await request.clone().text()))
          }
          const token = ctx.path === '/oauth2/token'
          const resume = ctx.path === '/oauth2/continue' || ctx.path === '/oauth2/consent'
          let params = ctx.method === 'POST' ? body : ctx.query
          if (resume) {
            const state = await getOAuthProviderState()
            if (combined && ctx.path === '/oauth2/consent' && (!state?.postLoginClearedForSession || (await getSessionFromCtx(ctx))?.session.id !== state.postLoginClearedForSession)) throw invalidRequest()
            const signed = new URLSearchParams(state?.query)
            // The provider repeats ba_param once for each name covered by the signature.
            signed.delete('ba_param')
            single(signed)
            if (body.client_id !== undefined || body.resource !== undefined || body.redirect_uri !== undefined) throw invalidRequest()
            if (signed.has('resource') && (signed.get('connection_session') === 'true') !== combined) throw invalidRequest()
            params = Object.fromEntries(signed)
          }
          if (token && ctx.headers?.get('authorization') && !tokenRequestClientId(body, ctx.headers.get('authorization'))) throw invalidRequest()
          const { resource, scope } = params ?? {}
          if (resource !== undefined && (typeof resource !== 'string' || !external?.resources.includes(resource))) {
            // No redirect URI has been verified yet.
            if (ctx.path === '/oauth2/authorize' && ctx.method === 'GET') throw ctx.redirect(`${ctx.context.baseURL}/error?error=invalid_target`)
            throw new APIError('BAD_REQUEST', { error: 'invalid_target' })
          }
          if (!external) {
            if (ctx.path === '/oauth2/consent' && body.accept === true) throw invalidRequest()
            return
          }
          if (resume && !resource && (!combined || ctx.path === '/oauth2/consent')) throw invalidRequest()
          if (combined && resume && (body.claims !== undefined || (ctx.path === '/oauth2/continue' && body.scope !== undefined))) throw invalidRequest()
          if ((!combined || token || resource) && (params?.claims !== undefined || body.claims !== undefined)) throw invalidRequest()
          for (const value of [scope, body.scope]) {
            if (value === undefined) continue
            if (typeof value !== 'string' || (resource && !matchesResource(external, resource, value.split(' ')))) throw new APIError('BAD_REQUEST', { error: 'invalid_scope' })
          }
          if (ctx.path === '/oauth2/consent' && body.accept === true) {
            // Consent is written before the provider re-enters authorize. Check the signed client first.
            const client = await ctx.context.adapter.findOne<Client>({ model: 'oauthClient', where: [{ field: 'clientId', value: params.client_id }] })
            const policy = client && resolve(client)
            if (!policy || policy.identity || !allowsGrant(policy, 'authorization_code', params.scope?.split(' ') ?? [], [params.resource])) throw invalidRequest()
            if (combined && params[connectParams.section] !== connectPageSection) throw invalidRequest()
            if (client && (combined || client.clientDiscoveryId === documentSource) && params.client_binding !== clientBinding(client, combined)) {
              // Revalidate the original redirect and show the current request before accepting any consent.
              const query = new URLSearchParams(params)
              query.delete('client_binding')
              return ctx.json({ redirect: true, url: `${ctx.context.baseURL}/oauth2/authorize?${query}` })
            }
          }
        }),
      }],
    },
  }) satisfies BetterAuthPlugin

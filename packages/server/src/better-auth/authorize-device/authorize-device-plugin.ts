import type { BetterAuthPlugin } from 'better-auth'
import { createAuthMiddleware } from 'better-auth/api'
import { decodeJwt } from 'jose'
import { grantOwnerToRevoke, securingPaths, type FinishedRequest } from '../mcp/revoke-grants'
import type { AuthContext } from '../organizations/store'
import { authorizeEndpoints, type AuthorizeOptions } from './authorize-endpoints'
import type { DeviceUser } from './current-demand'
import { endDeviceAuthorizations } from './device-records'
import { asksForLink, signInOrLink } from './device-sign-in'
import { changedMember, endLostGrants, roleLosingPaths } from './lost-roles'

const secondStepOff = '/two-factor/disable'

/** Whose devices a finished request ends the authorizations of: as for MCP clients, and whoever turned their second step off. */
export const devicesToEnd = (request: FinishedRequest) => {
  if (request.path !== secondStepOff) return grantOwnerToRevoke(request)
  return request.context.returned instanceof Error ? undefined : request.context.session?.user.id
}

/**
 * Lets a provider's server connect a device where the app needs its person. Its token sign-in with `deviceLink: true`
 * answers `{ url }`, a link to the app's own page (`/-/authorize`), which the person authorizes the device on
 * (`authorizeEndpoints`), or `{ signedIn: true }` (`signInOrLink`); it never answers a session's cookie. What they
 * authorized belongs to the device, outlives its sessions, and ends as MCP clients' grants do, or with the second step.
 * Right after the two-factor plugin, which leaves these sign-ins to it.
 */
export const authorizeDevicePlugin = ({ providers, ...options }: AuthorizeOptions & { providers: { provider: string; name: string }[] }) => {
  const ids = providers.map(({ provider }) => provider)
  return {
    id: 'protobase-authorize-device',
    endpoints: authorizeEndpoints(options),
    hooks: {
      after: [
        {
          matcher: (ctx) => asksForLink(ctx.path, ctx.body, ids),
          handler: createAuthMiddleware(async (ctx) => {
            const signedIn = ctx.context.newSession
            const { provider, idToken } = ctx.body as { provider: string; idToken: { token: string } }
            if (!signedIn) return
            ctx.context.responseHeaders?.delete('set-cookie')
            const device = { provider: providers.find((one) => one.provider === provider)!, subject: decodeJwt(idToken.token).sub!, idToken: idToken.token }
            return ctx.json(await signInOrLink(ctx.context as unknown as AuthContext, options.app, device, signedIn.session, signedIn.user as DeviceUser))
          }),
        },
        {
          matcher: (ctx) => ctx.path !== undefined && [...securingPaths, secondStepOff].includes(ctx.path),
          handler: createAuthMiddleware(async (ctx) => {
            const userId = devicesToEnd(ctx as FinishedRequest)
            if (userId) await endDeviceAuthorizations(ctx.context as unknown as AuthContext, userId, ids)
          }),
        },
        {
          matcher: (ctx) => ctx.path !== undefined && roleLosingPaths.includes(ctx.path),
          handler: createAuthMiddleware(async (ctx) => {
            const userId = changedMember(ctx.context.returned)
            if (userId) await endLostGrants(ctx.context as unknown as AuthContext, options.app, userId, ids)
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}

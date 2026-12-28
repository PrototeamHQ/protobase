import { APIError, createAuthEndpoint, getSessionFromCtx } from 'better-auth/api'
import * as z from 'zod'
import type { Limiter } from '../../limits/limiter'
import type { RoleDefinitions } from '../organizations/role-definitions'
import type { AuthContext } from '../organizations/store'
import type { PasskeyCeremony } from '../passkey-ceremony'
import { resolveActiveRole } from '../roles/active-role'
import { roleNotHeld } from '../roles/roles-plugin'
import type { SignInRefusal } from '../sign-in-enforcement'
import { isStaffSession } from '../staff-checks'
import { authenticatorOf, currentDemand, type DeviceApp } from './current-demand'
import type { DeviceProof } from './device-demand'
import { linkEnded, readLink, saveLink, type OpenLink } from './device-links'
import { linkSeconds, moveDevice } from './device-records'
import { checkCode, codeMethods, sendCode, type SecondStepApi } from './second-step-check'

/** How long an authorization lasts. */
export const authorizationSeconds = 30 * 24 * 60 * 60

// Tries at proving it is the person count per device, over every link and method, so a new link brings no new tries;
// emails count per person, over all their devices.
const triesLimit = { window: linkSeconds, max: 5 }
const emailsLimit = { window: linkSeconds, max: 3 }

const triesSpent: SignInRefusal = { code: 'AUTHORIZE_TRIES_SPENT', message: 'Too many tries. Wait ten minutes, then ask for a new link.' }
const emailsSpent: SignInRefusal = { code: 'AUTHORIZE_EMAILS_SPENT', message: 'Too many codes were emailed. Wait ten minutes, then ask for a new link.' }
const otherPerson: SignInRefusal = { code: 'AUTHORIZE_OTHER_PERSON', message: 'This passkey is not of the account the link is for.' }
const notEnough: SignInRefusal = { code: 'AUTHORIZE_NOT_PROVEN', message: 'The app needs more to authorize this device. Open the link again.' }

export type AuthorizeOptions = {
  app: DeviceApp
  limiter: Limiter
  passkeys: PasskeyCeremony
  definitions: RoleDefinitions
  /** The instance's own endpoints, once it exists. */
  api: () => SecondStepApi
}

const secretBody = z.object({ secret: z.string().min(1) })

type Request = Parameters<typeof getSessionFromCtx>[0]

/**
 * What the page of a link to authorize a device calls (`/-/authorize`). The link alone tells the device's name and
 * what the app asks, and changes nothing. A code or a passkey counts for the person the device belongs to alone, whoever
 * the browser is signed in as; their own session counts only where the app needs no more than their choice of a role.
 * None of these starts a session: the provider signs the device in.
 */
export const authorizeEndpoints = ({ app, limiter, passkeys, definitions, api }: AuthorizeOptions) => {
  const demandOn = (context: AuthContext, link: OpenLink) => currentDemand(context, app, link.user, link.organizationId)

  const rolesOf = (link: OpenLink, held: readonly string[]) => ({
    roles: held.map((name) => ({ name, label: definitions.labels[name] ?? name })),
    active: resolveActiveRole(held, [link.user.lastRole])!,
  })

  // Whose session the browser holds. A staff session is nobody's own.
  const signedInAs = async (ctx: Request, link: OpenLink) => {
    const session = await getSessionFromCtx(ctx)
    if (!session) return 'nobody'
    return session.user.id === link.userId && !isStaffSession(session.session) ? 'person' : 'other'
  }

  const takeTry = async (link: OpenLink) => {
    if ((await limiter.take(`authorize-device|${link.accountId}`, triesLimit)) > 0) throw new APIError('TOO_MANY_REQUESTS', triesSpent)
  }

  // Refuses proof the app does not take now.
  const checkTakes = async (context: AuthContext, link: OpenLink, proof: DeviceProof) => {
    const { held, missing, needed, takes, proves } = await demandOn(context, link)
    if (missing.length > 0 || !takes(proof)) throw new APIError('FORBIDDEN', notEnough)
    if (!held?.roles.length) throw new APIError('FORBIDDEN', roleNotHeld)
    return { ...held, needed, proves }
  }

  // Before a code or passkey is asked for. Where a choice of role is all the app needs, their session alone gives it: a
  // link never emails a code there.
  const checkAsks = async (context: AuthContext, link: OpenLink, proof: DeviceProof) => {
    if ((await checkTakes(context, link, proof)).needed === 'session') throw new APIError('FORBIDDEN', notEnough)
  }

  const authorize = async (context: AuthContext, link: OpenLink, role: string, proven: NonNullable<OpenLink['proven']>) => {
    const { roles, membership, proves } = await checkTakes(context, link, proven.proof)
    if (!roles.includes(role)) throw new APIError('FORBIDDEN', roleNotHeld)
    // The passkey they proved it with may be gone since.
    if (!(await proves(proven))) throw new APIError('FORBIDDEN', notEnough)
    const grant = { role, ...(link.organizationId && { organizationId: link.organizationId }), ...(membership && { membership }), ...proven }
    if (!(await moveDevice(context, link.accountId, link.generation, authorizationSeconds, grant))) throw new APIError('GONE', linkEnded)
    return { authorized: true as const }
  }

  // Someone with several roles chooses next, on a ticket only the page that proved it gets: the link is used up.
  const authorizeOrAskRole = async (context: AuthContext, link: OpenLink, proven: NonNullable<OpenLink['proven']>) => {
    const { roles } = await checkTakes(context, link, proven.proof)
    if (roles.length === 1) return authorize(context, link, roles[0]!, proven)
    const generation = await moveDevice(context, link.accountId, link.generation, linkSeconds)
    if (!generation) throw new APIError('GONE', linkEnded)
    const { id: _, user: __, expiresAt, ...kept } = link
    return { secret: await saveLink(context, { ...kept, generation, proven }, expiresAt), ...rolesOf(link, roles) }
  }

  return {
    /** `POST /authorize-device/open`: what the page shows next, for the link and whoever the browser is signed in as. */
    openAuthorizeLink: createAuthEndpoint('/authorize-device/open', { method: 'POST', body: secretBody }, async (ctx) => {
      const context = ctx.context as unknown as AuthContext
      const link = await readLink(context, ctx.body.secret)
      const { policy, held, missing, needed, proves } = await demandOn(context, link)
      const shown = { device: link.device, seconds: authorizationSeconds }
      // What they proved counts while the app takes it. Once it no longer does, the page asks for what it takes now.
      if (link.proven && missing.length === 0 && (await proves(link.proven))) {
        if (!held?.roles.length) throw new APIError('FORBIDDEN', roleNotHeld)
        return ctx.json({ ...shown, step: 'role' as const, ...rolesOf(link, held.roles) })
      }
      if (missing.length === 0 && needed && needed !== 'session') {
        // An authenticator app's step takes backup codes too, which are what is left without one or mail.
        const authenticator = !app.mail || (await authenticatorOf(context, link.userId)) !== undefined
        const codes = needed === 'second-step' ? [...(authenticator ? (['totp'] as const) : []), ...(app.mail ? (['otp'] as const) : [])] : []
        return ctx.json({ ...shown, step: 'prove' as const, codes, passkey: policy.passkey !== 'forbidden' })
      }
      // Only their own session can tell who chooses a role or sets something up.
      const who = await signedInAs(ctx, link)
      if (who !== 'person') return ctx.json({ ...shown, step: 'sign-in' as const, other: who === 'other' })
      if (missing.length > 0) return ctx.json({ ...shown, step: 'set-up' as const })
      if (!held?.roles.length) throw new APIError('FORBIDDEN', roleNotHeld)
      // Nothing is asked any more, such as after losing all roles but one: the device signs in without a link.
      if (!needed) throw new APIError('GONE', linkEnded)
      return ctx.json({ ...shown, step: 'role' as const, ...rolesOf(link, held.roles) })
    }),

    /** `POST /authorize-device/send-code`: emails the link's person a code, only ever on their press. */
    sendAuthorizeCode: createAuthEndpoint('/authorize-device/send-code', { method: 'POST', body: secretBody }, async (ctx) => {
      const context = ctx.context as unknown as AuthContext
      const link = await readLink(context, ctx.body.secret)
      await checkAsks(context, link, 'second-step')
      if ((await limiter.take(`authorize-device-email|${link.userId}`, emailsLimit)) > 0) throw new APIError('TOO_MANY_REQUESTS', emailsSpent)
      await sendCode({ context, headers: ctx.headers }, api(), link)
      return ctx.json({ sent: true })
    }),

    /** `POST /authorize-device/verify-code`: authorizes the device with a code of the person's second step, or asks for the role. */
    verifyAuthorizeCode: createAuthEndpoint('/authorize-device/verify-code', { method: 'POST', body: secretBody.extend({ method: z.enum(codeMethods), code: z.string().min(1) }) }, async (ctx) => {
      const context = ctx.context as unknown as AuthContext
      const link = await readLink(context, ctx.body.secret)
      await checkAsks(context, link, 'second-step')
      await takeTry(link)
      const factor = await authenticatorOf(context, link.userId)
      await checkCode({ context, headers: ctx.headers }, api(), link, ctx.body.method, ctx.body.code)
      return ctx.json(await authorizeOrAskRole(context, link, { proof: 'second-step', ...(factor && { factor }) }))
    }),

    /** `POST /authorize-device/passkey-options`: what the browser asks for a passkey with, naming none of the person's. */
    askAuthorizePasskey: createAuthEndpoint('/authorize-device/passkey-options', { method: 'POST', body: secretBody.extend({ rpId: z.string().optional() }) }, async (ctx) => {
      const context = ctx.context as unknown as AuthContext
      const link = await readLink(context, ctx.body.secret)
      await checkAsks(context, link, 'passkey')
      const { options } = await passkeys.ask(context, passkeys.domainFor(ctx.body.rpId), { token: passkeyToken(link), userVerified: true })
      return ctx.json(options)
    }),

    /** `POST /authorize-device/verify-passkey`: authorizes the device with the person's own passkey, or asks for the role. */
    verifyAuthorizePasskey: createAuthEndpoint('/authorize-device/verify-passkey', { method: 'POST', body: secretBody.extend({ response: z.record(z.any(), z.any()) }) }, async (ctx) => {
      const context = ctx.context as unknown as AuthContext
      const link = await readLink(context, ctx.body.secret)
      await checkAsks(context, link, 'passkey')
      await takeTry(link)
      const passkey = await passkeys.check(context, passkeyToken(link), ctx.body.response, { userVerified: true })
      if (passkey.userId !== link.userId) throw new APIError('FORBIDDEN', otherPerson)
      return ctx.json(await authorizeOrAskRole(context, link, { proof: 'passkey', factor: passkey.id }))
    }),

    /** `POST /authorize-device/choose-role`: authorizes the device with the role chosen, once the person proved it or by their session. */
    chooseAuthorizeRole: createAuthEndpoint('/authorize-device/choose-role', { method: 'POST', body: secretBody.extend({ role: z.string().min(1) }) }, async (ctx) => {
      const context = ctx.context as unknown as AuthContext
      const link = await readLink(context, ctx.body.secret)
      const proven = link.proven ?? { proof: 'session' as const }
      if (!link.proven && (await signedInAs(ctx, link)) !== 'person') throw new APIError('FORBIDDEN', notEnough)
      return ctx.json(await authorize(context, link, ctx.body.role, proven))
    }),
  }
}

const passkeyToken = ({ id }: OpenLink) => `protobase-authorize-passkey-${id}`

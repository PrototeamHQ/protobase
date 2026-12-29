import { authBasePath, isLocale } from '@protobase/schema/internal'
import { authorizeDeviceClient } from './authorize-device'
import { accountProfile } from './account-profile'
import { accountSecurity } from './account-security'
import { accountMailSenders } from './account-mail-senders'
import { accountTokens } from './account-tokens'
import { connectClient } from './connect'
import { AuthError, authError } from './auth-error'
import type { AuthUser, PlatformSignIn, SetupStatus, SignInMethod } from './auth-types'
import { betterAuthClient } from './better-auth-client'
import { organizationsClient } from './organizations'
import { rolesClient } from './roles'
import { usersClient } from './users'
import { signInFlows } from './sign-in-flows'
import { signInPolicyClient } from './sign-in-policy'
import { staffSignInClient } from './staff-sign-in'

export { AuthError }

export type AuthSessionOptions = {
  /** Origin of the server; defaults to the page's own. */
  origin?: string
  /** Where Better Auth is mounted. */
  basePath?: string
  fetch?: typeof fetch
  /** Refresh this long before the token expires. */
  refreshMarginMs?: number
  /** Called when a background refresh finds the session gone. */
  onSignedOut?: () => void
}

/** The expiry of a JWT in milliseconds, read from its payload (the signature is the server's business). */
export const tokenExpiry = (token: string) => {
  const payload = token.split('.')[1]
  if (!payload) throw new Error('Not a JWT')
  const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
  if (typeof json.exp !== 'number') throw new Error('The token has no expiry')
  return json.exp * 1000
}

/**
 * The browser side of Better Auth: sign in with a password, an emailed code or a passkey (with a second step for an
 * account with two-factor authentication), the account's name, password, devices, passkeys and two-factor authentication (`account`), the
 * sign-in policy for admins (`signInPolicy`), the people who can sign in for admins (`users`), staff of the operator
 * signing in as people (`staff`), organizations (`organizations`), the role the session acts with (`roles`), allowing an outside app such as an MCP client (`connect`), and a short-lived
 * JWT held in memory only (never in storage), fetched with the session cookie and refreshed before it expires.
 */
export const createAuthSession = (options: AuthSessionOptions = {}) => {
  const origin = options.origin ?? globalThis.location?.origin ?? 'http://localhost'
  const basePath = options.basePath ?? authBasePath
  const margin = options.refreshMarginMs ?? 60_000
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init))
  const client = betterAuthClient(origin, basePath, doFetch as typeof fetch)
  const staff = staffSignInClient(client)

  let cached: { token: string; expiresAt: number } | undefined
  let pending: Promise<string | undefined> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  const forget = () => {
    cached = undefined
    clearTimeout(timer)
  }

  const load = async () => {
    // Dropped first, so a token naming the session as it was never outlives a fetch that got no answer
    forget()
    const { data } = await client.$fetch<{ token: string }>('/token')
    if (!data?.token) return
    cached = { token: data.token, expiresAt: tokenExpiry(data.token) }
    timer = setTimeout(() => void token({ refresh: true }).then((fresh) => fresh || options.onSignedOut?.()), Math.max(1000, cached.expiresAt - Date.now() - margin))
    return cached.token
  }

  /** The bearer token; a cached one is reused until it is within the margin of expiring. `undefined` when signed out. */
  const token = async ({ refresh = false }: { refresh?: boolean } = {}) => {
    if (!refresh && cached && cached.expiresAt - Date.now() > margin) return cached.token
    pending ??= load().finally(() => {
      pending = undefined
    })
    return pending
  }

  return {
    token,

    /**
     * Whether the first admin is still missing, and how people can sign in. Every server has a login, so a 404 means the
     * URL is not a Protobase server. A server from before sign-in methods were listed offers passwords only.
     */
    status: async (): Promise<SetupStatus> => {
      const response = await doFetch(`${origin}${basePath}/status`)
      if (response.status === 404) throw new AuthError('This server has no sign-in. Is the API URL right?', 404)
      if (!response.ok) throw new AuthError('Could not read the sign-in status', response.status)
      const body = (await response.json()) as Partial<SetupStatus> & { platformProviders?: PlatformSignIn[] }
      return {
        needsAdmin: Boolean(body.needsAdmin),
        ...(body.needsAdmin && body.firstAdminUrl && { firstAdminUrl: body.firstAdminUrl }),
        signInMethods: body.signInMethods ?? ['password'],
        ...(body.signInFirst === 'emailCode' && { signInFirst: 'emailCode' }),
        passwordReset: Boolean(body.passwordReset),
        ...(body.changeEmail && { changeEmail: true }),
        ...(body.accountDeletion && { accountDeletion: true }),
        ...(body.signUp && { signUp: true }),
        ...(body.signUp && body.signUpFields && { signUpFields: body.signUpFields }),
        socialProviders: body.socialProviders ?? [],
        ...(body.platformProviders && { platformProviders: body.platformProviders }),
        ...(body.deviceLinks && { deviceLinks: true }),
        samlProviders: body.samlProviders ?? [],
        ...(body.staffSignIn && { staffSignIn: body.staffSignIn }),
        ...(body.passkeyDomains && { passkeyDomains: body.passkeyDomains }),
        ...(body.organizations && { organizations: body.organizations }),
        ...(body.peopleDirectory && { peopleDirectory: true }),
        ...(body.anonymous && { anonymous: true }),
        ...(body.mcp && { mcp: { url: body.mcp.url } }),
        ...(body.personalAccessTokens && { personalAccessTokens: true }),
        ...(body.personalMail && body.personalMail.length > 0 && { personalMail: body.personalMail }),
        ...(isLocale(body.locale) && { locale: body.locale }),
        ...(body.appName && { appName: body.appName }),
        ...(body.appIcon && { appIcon: body.appIcon }),
        ...(body.runsOnNote && { runsOnNote: true }),
        ...(body.signIn && { signIn: body.signIn }),
      }
    },

    /**
     * Trades a one-time code from the page's address with the function at `path` that the status's `signIn.redeem` names,
     * without a session: posts `{ code, path: at }`, `at` the page it was opened on without the code, and resolves to
     * where the function's answer says to go next, its `url`; rejects with `AuthError` when it refuses the code.
     */
    redeem: async (path: string, code: string, at: string): Promise<string> => {
      const response = await doFetch(`${origin}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, path: at }) })
      if (!response.ok) throw new AuthError('The link could not be used', response.status)
      const body = (await response.json()) as { url?: unknown }
      if (typeof body.url !== 'string') throw new AuthError('The link was used, but the app said nowhere to go', response.status)
      return body.url
    },

    /**
     * Reads a public function the status's `signIn.data` names, at `path` with `query`, without a session, for the
     * sign-in page's notices to decide on; resolves to its JSON answer, rejects with `AuthError` when it fails.
     */
    readPublic: async (path: string, query: Record<string, string> = {}): Promise<unknown> => {
      const search = new URLSearchParams(query).toString()
      const response = await doFetch(`${origin}${path}${search ? `?${search}` : ''}`, { headers: { accept: 'application/json' } })
      if (!response.ok) throw new AuthError('The sign-in page could not read what it shows', response.status)
      return response.json()
    },

    /** The signed-in user from the session cookie, or `undefined`. */
    // No session is an answer; a session endpoint that failed is not, so a caller does not take it for signed out
    session: async (): Promise<AuthUser | undefined> => {
      const { data, error } = await client.getSession()
      if (error && error.status !== 401) throw authError(error, 'Could not read your session')
      return data?.user as AuthUser | undefined
    },

    ...signInFlows(client, () => token({ refresh: true })),

    /**
     * Starts sign-in with a provider such as `github`: resolves with the provider's authorization URL, for the page to go to.
     * The provider sends the browser back to `callbackURL` signed in, or with `?error=<code>`, for example
     * `signup_disabled` when no account here has that provider account or its address, or with
     * `?second-step=<methods>` when the person's second step is due, which `verifyTwoFactor` then takes.
     */
    signInSocial: async (provider: string, callbackURL: string) => {
      const { data, error } = await client.signIn.social({ provider, callbackURL, errorCallbackURL: callbackURL, disableRedirect: true })
      if (error || !data?.url) throw authError(error, 'Sign-in failed')
      return data.url
    },

    /**
     * Starts sign-in with one of the app's SAML identity providers by its id: resolves with the provider's sign-in URL,
     * for the page to go to. The provider sends the browser back to `callbackURL` signed in, or with `?error=<code>`,
     * for example `EMAIL_DOMAIN_NOT_ALLOWED` for an address outside the provider's domains, or `account_not_linked`.
     */
    signInSaml: async (providerId: string, callbackURL: string) => {
      const { data, error } = await client.$fetch<{ url: string }>('/sign-in/sso', { method: 'POST', body: { providerId, callbackURL, errorCallbackURL: callbackURL } })
      if (error || !data?.url) throw authError(error, 'Sign-in failed')
      return data.url
    },

    signOut: async () => {
      forget()
      await client.signOut()
    },

    /**
     * Deletes the signed-in person's account with its sessions and sign-in methods, when the server allows it
     * (`status().accountDeletion`), and signs this device out. Without `password` the session must have signed in within
     * the last day (`SESSION_EXPIRED`); the last admin (`LAST_ADMIN`) and a locked account (`ACCOUNT_LOCKED`) are refused.
     */
    deleteAccount: async (password?: string) => {
      const { error } = await client.deleteUser(password ? { password } : {})
      if (error) throw authError(error, 'Could not delete your account')
      forget()
    },

    /**
     * Emails a reset link when an account has this address; the answer is the same either way. The link leads back to
     * `redirectTo`, with `token` (or `error=INVALID_TOKEN`) added to its query.
     */
    requestPasswordReset: async (email: string, redirectTo: string) => {
      const { error } = await client.requestPasswordReset({ email, redirectTo })
      if (error) throw authError(error, 'Could not send the reset link')
    },

    /** Sets a new password with the token from a reset link; the link works once. */
    resetPassword: async (token: string, newPassword: string) => {
      const { error } = await client.resetPassword({ token, newPassword })
      if (error) throw authError(error, 'Could not set the password')
    },

    account: { ...accountSecurity(client), ...accountProfile(client), ...accountTokens(client), ...accountMailSenders(client) },
    /** The page of a link to authorize a device, such as a chatbot. */
    authorizeDevice: authorizeDeviceClient(client),
    connect: connectClient(client),
    organizations: organizationsClient(client, () => token({ refresh: true })),
    roles: rolesClient(client, () => token({ refresh: true })),
    signInPolicy: signInPolicyClient(client),
    users: usersClient(client),
    staff: {
      ...staff,
      // The token was the person's; the browser is signed out.
      stop: async () => {
        forget()
        await staff.stop()
      },
    },
  }
}

type LiveAuthSession = ReturnType<typeof createAuthSession>
type Organizations = LiveAuthSession['organizations']

/** A sign-in session. Custom sessions may supply a paged organization directory. */
export type AuthSession = Omit<LiveAuthSession, 'organizations'> & {
  organizations: Omit<Organizations, 'peoplePage'> & Partial<Pick<Organizations, 'peoplePage'>>
}

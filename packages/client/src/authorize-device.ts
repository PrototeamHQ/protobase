import { authError } from './auth-error'
import type { RoleLabel, TwoFactorMethod } from './auth-types'
import type { BetterAuthClient } from './better-auth-client'
import { askPasskey, type PasskeyRequest } from './passkey-prompt'

/** The roles to choose from, and the one the person last worked with. */
export type AuthorizeRoles = { roles: Pick<RoleLabel, 'name' | 'label'>[]; active: string }

/**
 * What a link to authorize a device asks next: a code of one of `codes` or a passkey, the role, signing in to the app
 * first (`other`: the browser is signed in as someone else), or setting up what the app requires.
 */
export type AuthorizeStep =
  | { step: 'prove'; codes: TwoFactorMethod[]; passkey: boolean }
  | ({ step: 'role' } & AuthorizeRoles)
  | { step: 'sign-in'; other: boolean }
  | { step: 'set-up' }

/** An open link: the name of the device it is for, how many seconds the authorization lasts, and what is asked next. */
export type AuthorizeLink = { device: string; seconds: number } & AuthorizeStep

/** The device is authorized, or its role is still to choose, with a `secret` that takes the link's place. */
export type AuthorizeAnswer = { authorized: true } | ({ authorized?: undefined; secret: string } & AuthorizeRoles)

/**
 * The page of a link to authorize a device, by the `secret` in the link. The link signs nobody in and neither does
 * this: once the device is authorized, its provider's next sign-in goes through. A link that expired or was used
 * rejects with `AUTHORIZE_LINK_ENDED`.
 */
export const authorizeDeviceClient = (client: BetterAuthClient) => {
  const post = async <T>(step: string, body: { secret: string } & Record<string, unknown>) => {
    const { data, error } = await client.$fetch<T>(`/authorize-device/${step}`, { method: 'POST', body })
    if (error || !data) throw authError(error, 'Could not authorize the device')
    return data as T
  }

  return {
    /** What the page shows next, for whoever this browser is signed in as; it changes nothing. */
    open: (secret: string) => post<AuthorizeLink>('open', { secret }),

    /** Emails the person a code. */
    sendCode: async (secret: string) => {
      await post('send-code', { secret })
    },

    /** Authorizes the device with a code of the person's second step. */
    verifyCode: (secret: string, { method, code }: { method: TwoFactorMethod | 'backup'; code: string }) => post<AuthorizeAnswer>('verify-code', { secret, method, code }),

    /** Authorizes the device with the person's passkey for `domain`, as `signInWithPasskey` asks for it. */
    verifyPasskey: async (secret: string, domain?: string) => {
      const response = await askPasskey(await post<PasskeyRequest>('passkey-options', { secret, ...(domain && { rpId: domain }) }))
      return post<AuthorizeAnswer>('verify-passkey', { secret, response })
    },

    /** Authorizes the device with the role chosen. */
    chooseRole: (secret: string, role: string) => post<AuthorizeAnswer>('choose-role', { secret, role }),
  }
}

export type AuthorizeDeviceClient = ReturnType<typeof authorizeDeviceClient>

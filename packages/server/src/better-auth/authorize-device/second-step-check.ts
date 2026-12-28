import { makeSignature } from 'better-auth/crypto'
import type { AuthContext } from '../organizations/store'
import { twoFactorCookie } from '../second-step-notes'
import type { OpenLink } from './device-links'

export const codeMethods = ['totp', 'otp', 'backup'] as const
export type CodeMethod = (typeof codeMethods)[number]

type CodeCall = (input: { headers: Headers; body: { code: string } }) => Promise<{ token: string | null; user: { id: string } }>

/** The app's own second-step calls, made inside the server. */
export type SecondStepApi = {
  verifyTOTP: CodeCall
  verifyTwoFactorOTP: CodeCall
  verifyBackupCode: CodeCall
  sendTwoFactorOTP: (input: { headers: Headers }) => Promise<unknown>
}

type Context = { context: AuthContext; headers?: Headers | undefined }

// The headers of a request that brings nothing but the cookie of the link's own sign-in waiting for its second step.
// Without the browser's session, the code is checked against the link's person, whoever is signed in, and the
// browser's session stays as it is.
const asPending = async ({ context, headers }: Context, { id, userId, expiresAt }: OpenLink) => {
  const challenge = `2fa-${id}`
  if (!(await context.internalAdapter.findVerificationValue(challenge))) {
    await context.internalAdapter.createVerificationValue({ identifier: challenge, value: userId, expiresAt })
    await context.internalAdapter.createVerificationValue({ identifier: `2fa-attempts-${challenge}`, value: '0', expiresAt })
  }
  const pending = new Headers(headers)
  pending.delete('authorization')
  pending.set('cookie', `${context.createAuthCookie(twoFactorCookie).name}=${encodeURIComponent(`${challenge}.${await makeSignature(challenge, context.secret)}`)}`)
  return pending
}

/** Emails the link's person a code for their second step. */
export const sendCode = async (ctx: Context, api: SecondStepApi, link: OpenLink) => {
  await api.sendTwoFactorOTP({ headers: await asPending(ctx, link) })
}

/** Checks a code of the link's person as signing in does, its lock after wrong ones included, and starts no session. */
export const checkCode = async (ctx: Context, api: SecondStepApi, link: OpenLink, method: CodeMethod, code: string) => {
  const verify = method === 'totp' ? api.verifyTOTP : method === 'otp' ? api.verifyTwoFactorOTP : api.verifyBackupCode
  const { token } = await verify({ headers: await asPending(ctx, link), body: { code } })
  if (!token) throw new Error('The second step answered no session')
  await ctx.context.internalAdapter.deleteSession(token)
}

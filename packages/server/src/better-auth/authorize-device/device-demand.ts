import { missingRequiredMethods, type SignInPolicy } from '../sign-in-policy'

/**
 * What the person proved it was them with, weakest first: their own session in the browser, the code of their second
 * step, or a passkey, which is two factors on its own.
 */
export const deviceProofs = ['session', 'second-step', 'passkey'] as const
export type DeviceProof = (typeof deviceProofs)[number]

type Account = { twoFactor: boolean; passkeys: number; roles: readonly string[] }

/**
 * What the app asks of the person before a device may act for them: what its policy requires and they lack, and the
 * least they must prove, `undefined` when it needs nothing of them. Several roles need their choice.
 */
export const deviceDemand = (policy: SignInPolicy, { twoFactor, passkeys, roles }: Account) => {
  const missing = missingRequiredMethods(policy, { twoFactor, passkeys })
  const needed: DeviceProof | undefined = policy.passkey === 'required' ? 'passkey' : twoFactor ? 'second-step' : roles.length > 1 ? 'session' : undefined
  return { missing, needed }
}

/** Whether `proof` is enough where the app asks for `needed`. */
export const isEnough = (proof: DeviceProof, needed: DeviceProof) => deviceProofs.indexOf(proof) >= deviceProofs.indexOf(needed)

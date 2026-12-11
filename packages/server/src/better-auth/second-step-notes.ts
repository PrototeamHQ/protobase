import type { AuthContext } from './organizations/store'

// The two-factor plugin's cookie, which names the sign-in waiting for its second step, and how long it lasts by default.
export const twoFactorCookie = 'two_factor'
export const secondStepSeconds = 600

/**
 * How long a note about a sign-in waiting for its second step lasts: past its challenge by a minute, so a step that
 * spent the challenge just before it expired still finds the note when its session starts.
 */
export const secondStepNoteSeconds = secondStepSeconds + 60

/** The endpoints that take the second step and start the session it was waiting for. */
export const secondStepPaths = ['/two-factor/verify-totp', '/two-factor/verify-otp', '/two-factor/verify-backup-code']

/** The identifier of the two-factor cookie an answer sets, its signed value being `<identifier>.<signature>`. */
export const setTwoFactorIdentifier = (headers: Headers | null | undefined, name: string) => {
  const line = headers?.getSetCookie().find((cookie) => cookie.startsWith(`${name}=`))
  const value = line && decodeURIComponent(line.slice(name.length + 1).split(';')[0]!)
  return value ? value.slice(0, value.lastIndexOf('.')) || undefined : undefined
}

type Stores = Pick<AuthContext['internalAdapter'], 'createVerificationValue' | 'findVerificationValue' | 'deleteVerificationByIdentifier'>

/**
 * A note about a sign-in waiting for its second step, kept under `prefix` and the identifier of its two-factor cookie
 * until the step is taken: `identifier` names it, `save` writes it, `read` reads it, `forget` deletes it, and `take`
 * reads it once and forgets it.
 */
export const secondStepNote = <Value>(prefix: string) => {
  const identifier = (twoFactorIdentifier: string) => `${prefix}${twoFactorIdentifier}`
  return {
    identifier,
    save: async ({ internalAdapter }: { internalAdapter: Stores }, twoFactorIdentifier: string, value: Value, expiresAt: Date) => {
      await internalAdapter.createVerificationValue({ identifier: identifier(twoFactorIdentifier), value: JSON.stringify(value), expiresAt })
    },
    read: async ({ internalAdapter }: { internalAdapter: Stores }, twoFactorIdentifier: string) => {
      const note = await internalAdapter.findVerificationValue(identifier(twoFactorIdentifier))
      return note ? (JSON.parse(note.value) as Value) : undefined
    },
    forget: async ({ internalAdapter }: { internalAdapter: Stores }, twoFactorIdentifier: string) => {
      await internalAdapter.deleteVerificationByIdentifier(identifier(twoFactorIdentifier))
    },
    take: async ({ internalAdapter }: { internalAdapter: Stores }, twoFactorIdentifier: string) => {
      const note = await internalAdapter.findVerificationValue(identifier(twoFactorIdentifier))
      if (!note) return
      await internalAdapter.deleteVerificationByIdentifier(identifier(twoFactorIdentifier))
      return JSON.parse(note.value) as Value
    },
  }
}

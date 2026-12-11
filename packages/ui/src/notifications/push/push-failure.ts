import { ApiError } from '@protobase/client'

/** Push was turned off, but the device could not store that the user chose it, so it holds only until the app closes. */
export class PushChoiceNotStored extends Error {
  constructor() {
    super('Push is off, but this device could not store that the user turned it off')
  }
}

const isNamed = (error: unknown, name: string): error is Error => error instanceof Error && error.name === name

/** Whether `error` is a push provider's `PushRegistrationError`: the push service refused to register the app. */
export const isRegistrationError = (error: unknown): error is Error => isNamed(error, 'PushRegistrationError')

/** Why turning push on or off failed, for the bell to say. */
export type PushFailure =
  | { kind: 'registration'; reason: string }
  | { kind: 'no-token' }
  | { kind: 'refused'; reason: string }
  | { kind: 'off-not-stored' }
  | { kind: 'other'; reason: string }

/** The failure `error`, thrown by turning push on or off, stands for. */
export const pushFailure = (error: unknown): PushFailure => {
  if (isRegistrationError(error)) return { kind: 'registration', reason: error.message }
  if (isNamed(error, 'PushTokenTimeout')) return { kind: 'no-token' }
  if (error instanceof PushChoiceNotStored) return { kind: 'off-not-stored' }
  if (error instanceof ApiError) return { kind: 'refused', reason: error.message }
  return { kind: 'other', reason: error instanceof Error ? error.message : String(error) }
}

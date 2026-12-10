import { ApiError, type DevicesClient } from '@protobase/client'
import type { PushChoices } from './push-choices'
import { isRegistrationError, PushChoiceNotStored } from './push-failure'
import type { PushProvider } from './push-provider'
import type { PushRecord, PushRecords } from './push-records'

/** Whether this device gets the signed-in user's push: it cannot, it does not, it does, or the user blocked it. */
export type PushState = 'unsupported' | 'off' | 'on' | 'blocked'

/** The signed-in user, and whether they signed in as themselves rather than staff signed in as them. */
export type PushUser = { id: string; own: boolean }

export type PushFlowOptions = {
  provider: PushProvider
  records: PushRecords
  /** What each user chose for push on this device, the only thing that lets the app register them by itself. */
  choices: PushChoices
  devices: Pick<DevicesClient, 'register' | 'remove'>
  /** Who is signed in now, read again after every step that waits. */
  user: () => PushUser | undefined
  userAgent: string
  /** The app's name, which the service worker shows for a push without a title. */
  appName: () => Promise<string>
  /** Sends a registration the push service refused to the app's error reporting. */
  report: (error: unknown) => void
  /** How long turning off waits for the push service and the server before it goes on regardless. */
  waitMs?: number
}

/** Someone else signed in while push was being turned on. */
class SignedInChanged extends Error {}

const isRefusal = (error: unknown, slug: 'device-held' | 'other-user') => error instanceof ApiError && error.status === 409 && error.slug === slug

// What leaves push off without a word: the push service refusing the app, or the server giving the device to another user.
const dropsPush = (error: unknown) => isRegistrationError(error) || isRefusal(error, 'device-held') || isRefusal(error, 'other-user')

// The promise, or nothing once `ms` have passed.
const within = (ms: number, promise: Promise<unknown>) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))])

/**
 * Push on this device for the signed-in user, through `provider`. Push is registered only for someone signed in as
 * themselves who turned it on here, and kept for that same user alone: the app registers a user by itself only when
 * they turned push on on this device and did not turn it off since. Signing out, or someone else signing in, forgets
 * the registration here and ends it at the provider.
 */
export const pushFlow = ({ provider, records, choices, devices, user, userAgent, appName, report, waitMs = 3000 }: PushFlowOptions) => {
  // Nothing of the registration stays here: the record, and the registration at the provider.
  const drop = async () => {
    await records.clear()
    await provider.unregister()
  }

  // As `drop`, removing the server's device of `record` too, waiting at most `waitMs` on the provider and the server,
  // which may fail or have nothing to end: signing out goes on regardless.
  const removeHere = async (record: PushRecord | undefined) => {
    await records.clear()
    await within(waitMs, Promise.allSettled([provider.unregister(), record?.deviceId ? devices.remove(record.deviceId) : Promise.resolve()]))
  }

  // Registers at the provider and saves the device for `signedIn`, who must still be the one signed in after each step.
  const register = async (signedIn: PushUser) => {
    const same = () => user()?.id === signedIn.id && user()?.own === true
    const { token, device } = await provider.register()
    if (!same()) throw new SignedInChanged()
    const saved = await devices.register({ ...device, userAgent, userId: signedIn.id })
    if (!same()) throw new SignedInChanged()
    await records.write({ userId: signedIn.id, endpoint: token, appName: await appName(), deviceId: saved.id })
    return saved
  }

  // One turn-on: a failure drops what it left; a refusal by the push service is reported.
  const attempt = async (signedIn: PushUser): Promise<PushState> => {
    try {
      await register(signedIn)
      return 'on'
    } catch (error) {
      if (isRegistrationError(error)) report(error)
      await drop()
      if (error instanceof SignedInChanged || isRefusal(error, 'other-user')) return 'off'
      throw error
    }
  }

  const state = async (): Promise<PushState> => {
    if (!(await provider.detect())) return 'unsupported'
    const permission = await provider.permission()
    if (permission === 'denied') return 'blocked'
    const [signedIn, record] = [user(), await records.read()]
    return signedIn && permission === 'granted' && record?.userId === signedIn.id ? 'on' : 'off'
  }

  /**
   * Turns push on for the signed-in user, from their click: asks for the permission first, as a browser allows only
   * during the click, then registers. Staff signed in as the user, a visitor, a refused permission or someone else
   * signing in meanwhile leave push off. A token another user holds was ended by the drop, so one fresh registration is
   * tried. Anything else that keeps push off throws, for the bell to say.
   */
  const turnOn = async (): Promise<PushState> => {
    const signedIn = user()
    if (!signedIn?.own) return state()
    if ((await provider.requestPermission()) !== 'granted') return state()
    if (!(await provider.detect())) return 'unsupported'
    choices.set(signedIn.id, 'on')
    try {
      return await attempt(signedIn)
    } catch (error) {
      if (!isRefusal(error, 'device-held')) throw error
      return attempt(signedIn)
    }
  }

  /**
   * Turns push off here: forgets it, ends it at the provider and removes the device. When the user `chosen` it, rather
   * than signing out, the app no longer registers them by itself; when the device cannot store that choice, push is
   * still off until the app closes, and this throws `PushChoiceNotStored`, for the bell to say.
   */
  const turnOff = async ({ chosen = false }: { chosen?: boolean } = {}) => {
    const signedIn = user()
    const stored = !chosen || !signedIn?.own || choices.set(signedIn.id, 'off')
    await removeHere(await records.read())
    if (!stored) throw new PushChoiceNotStored()
  }

  /** As `turnOff`, for a session already over, whose device the server can no longer be asked to remove. */
  const forget = () => removeHere(undefined)

  /**
   * Takes the signed-in user in, on every load and sign-in, never asking for the permission. A registration here for
   * anyone else is dropped. The user's own is registered again, as the provider may have renewed its token, and the
   * device of an older token removed; one left behind after they turned push off is removed. Without one, a user who
   * turned push on here before is registered again.
   */
  const adopt = async (signedIn: PushUser) => {
    if (!(await provider.detect())) return
    const record = await records.read()
    if (record && record.userId !== signedIn.id) return drop()
    if (!signedIn.own) return
    const choice = choices.of(signedIn.id)
    if (record && choice === 'off') return removeHere(record)
    if (!record && choice !== 'on') return
    if ((await provider.permission()) !== 'granted') {
      if (record) await drop()
      return
    }
    try {
      const saved = await register(signedIn)
      if (record?.deviceId && record.deviceId !== saved.id) await devices.remove(record.deviceId)
    } catch (error) {
      if (error instanceof SignedInChanged) return
      if (!dropsPush(error)) throw error
      if (isRegistrationError(error)) report(error)
      await drop()
    }
  }

  return { state, turnOn, turnOff, forget, adopt }
}

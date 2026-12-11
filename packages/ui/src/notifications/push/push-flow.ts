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

/** Someone else signed in, or the user turned push off, while push was being registered. */
class Superseded extends Error {}

const isRefusal = (error: unknown, slug: 'device-held' | 'other-user') => error instanceof ApiError && error.status === 409 && error.slug === slug

// The server giving the device to another user, which leaves push off here without a word.
const isTaken = (error: unknown) => isRefusal(error, 'device-held') || isRefusal(error, 'other-user')

// The promise's value, or `undefined` once `ms` have passed.
const within = <T>(ms: number, promise: Promise<T>) => Promise.race([promise, new Promise<undefined>((resolve) => setTimeout(resolve, ms))])

/**
 * Push on this device for the signed-in user, through `provider`. Push is registered only for someone signed in as
 * themselves who turned it on here, and kept for that same user alone: the app registers a user by itself only when
 * they turned push on on this device and did not turn it off since. Signing out, or someone else signing in, forgets
 * the registration here and ends it at the provider.
 */
export const pushFlow = ({ provider, records, choices, devices, user, userAgent, appName, report, waitMs = 3000 }: PushFlowOptions) => {
  // Ends push here along with `local`, waiting at most `waitMs`, and answers how `local` ended, if it did in time.
  // Neither the record, the provider nor the server can keep a sign-out from going on, or hide the failure that
  // started a cleanup: a device left on the server goes once the push service reports its token gone.
  const endHere = async (local: Promise<unknown>) => (await within(waitMs, Promise.allSettled([local, provider.unregister()])))?.[0]

  /**
   * Ends push here without asking the server, as for a session already over, whose device the server can no longer be
   * asked to remove. It never fails, so the failure that started a cleanup stays the one reported.
   */
  const forget = async () => {
    await endHere(records.clear())
  }

  // Removes the record's device on the server, then forgets the record; a device that could not be removed stays in
  // the record, for a later turn-off to remove.
  const removeRecord = async () => {
    const record = await records.read()
    if (record?.deviceId) await devices.remove(record.deviceId)
    await records.clear()
  }

  // Whether `signedIn` is still signed in as themselves and has not turned push off meanwhile.
  const stillWanted = (signedIn: PushUser) => user()?.id === signedIn.id && user()?.own === true && choices.of(signedIn.id) !== 'off'

  // Keeps the server's device `deviceId` in the record; one the record did not hold before (`held`) is removed again when
  // the record cannot be written, as nothing here could remove it later.
  const keepDevice = async (record: PushRecord, deviceId: string, held: string | undefined) => {
    try {
      await records.write({ ...record, deviceId })
    } catch (error) {
      if (deviceId !== held) await devices.remove(deviceId)
      throw error
    }
  }

  // Registers at the provider and saves the device for `signedIn`, who must still want it after each step. The record
  // is written before the server can push to the device, so the service worker shows that first push; until the new
  // device is saved it keeps `held`, the device it held before.
  const register = async (signedIn: PushUser, held?: string) => {
    const { token, device } = await provider.register()
    if (!stillWanted(signedIn)) throw new Superseded()
    const record = { userId: signedIn.id, endpoint: token, appName: await appName() }
    await records.write({ ...record, ...(held && { deviceId: held }) })
    const saved = await devices.register({ ...device, userAgent, userId: signedIn.id })
    if (!stillWanted(signedIn)) throw new Superseded()
    await keepDevice(record, saved.id, held)
    return saved
  }

  // One turn-on: a failure drops what it left; a refusal by the push service is reported.
  const attempt = async (signedIn: PushUser): Promise<PushState> => {
    try {
      await register(signedIn)
      return 'on'
    } catch (error) {
      if (isRegistrationError(error)) report(error)
      await forget()
      if (error instanceof Superseded || isRefusal(error, 'other-user')) return 'off'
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
   * signing in meanwhile leave push off. A token another user holds was ended by that cleanup, so one fresh registration is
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
   * Turns push off here: ends it at the provider, removes the device and forgets it. When the user `chosen` it, rather
   * than signing out, the app no longer registers them by itself, a registration under way stops, and a device the
   * server could not remove throws, for the bell to say, and stays for the next turn-off; when the device cannot store
   * that choice, push is still off until the app closes, and this throws `PushChoiceNotStored`.
   */
  const turnOff = async ({ chosen = false }: { chosen?: boolean } = {}) => {
    const signedIn = user()
    const stored = !chosen || !signedIn?.own || choices.set(signedIn.id, 'off')
    const removal = await endHere(removeRecord())
    if (chosen && removal?.status === 'rejected') throw removal.reason
    if (!stored) throw new PushChoiceNotStored()
  }

  /**
   * Takes the signed-in user in, on every load and sign-in, never asking for the permission. A registration here for
   * anyone else is dropped. The user's own is registered again, as the provider may have renewed its token, and the
   * device of an older token removed; one left behind after they turned push off is removed. Without one, a user who
   * turned push on here before is registered again. A turn-off while it registers wins. The push service refusing the
   * app is reported and keeps the registration the record holds, which may still deliver; the next load tries again.
   * When push cannot stay on, its device on the server goes with the record, so nothing keeps sending to a device the
   * record no longer names.
   */
  const adopt = async (signedIn: PushUser) => {
    const record = await records.read()
    if (record && record.userId !== signedIn.id) return forget()
    if (!signedIn.own) return
    const choice = choices.of(signedIn.id)
    if (record && choice === 'off') {
      await endHere(removeRecord())
      return
    }
    if (!record && choice !== 'on') return
    if (!(await provider.detect())) return
    if ((await provider.permission()) !== 'granted') {
      if (record) await endHere(removeRecord())
      return
    }
    try {
      const saved = await register(signedIn, record?.deviceId)
      if (record?.deviceId && record.deviceId !== saved.id) await devices.remove(record.deviceId)
    } catch (error) {
      if (error instanceof Superseded) {
        if (choices.of(signedIn.id) === 'off') await forget()
        return
      }
      if (isRegistrationError(error)) {
        report(error)
        return
      }
      if (!isTaken(error)) throw error
      await endHere(removeRecord())
    }
  }

  return { state, turnOn, turnOff, forget, adopt }
}

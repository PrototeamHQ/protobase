import { strongSignInPath } from '@protobase/schema/internal'
import type { Transport } from './transport'

/**
 * When the signed-in person's own sign-in last proved a passkey or a second step (`/api/strong-sign-in`), as an ISO
 * time by this device's clock, its age as the server counts it taken from now, so a clock that is off asks neither too
 * soon nor never; `null` without one, such as for staff signed in as them.
 */
export const strongSignInAt =
  (send: Transport, now: () => number = Date.now) =>
  async (): Promise<string | null> => {
    const { at, age } = (await (await send({ method: 'GET', path: strongSignInPath(''), system: true })).json()) as { at: string | null; age?: number }
    if (at === null) return null
    return typeof age === 'number' ? new Date(now() - age).toISOString() : at
  }

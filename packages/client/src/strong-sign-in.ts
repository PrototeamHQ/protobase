import { strongSignInPath } from '@protobase/schema/internal'
import type { Transport } from './transport'

/**
 * When the signed-in person's own sign-in last proved a passkey or a second step (`/api/strong-sign-in`), as an ISO
 * time, or `null` without one, such as for staff signed in as them.
 */
export const strongSignInAt = (send: Transport) => async (): Promise<string | null> =>
  ((await (await send({ method: 'GET', path: strongSignInPath(''), system: true })).json()) as { at: string | null }).at

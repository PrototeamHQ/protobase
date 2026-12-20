import { socketTicketsPath } from '@protobase/schema/internal'
import type { Transport } from './transport'

/**
 * A ticket that opens the socket of the function `fn` as the signed-in person, as its URL's `ticket`, for a page that
 * holds no credential of theirs, such as a sandboxed frame: it opens within a minute, and the socket it opens closes
 * once their session ends.
 */
export const socketTicket = (send: Transport) => async (fn: string): Promise<string> =>
  ((await (await send({ method: 'POST', path: socketTicketsPath('', fn), system: true })).json()) as { ticket: string }).ticket

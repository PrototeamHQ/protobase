import type { Styled } from './block-props'
import { defineBlock } from './create-node'

/**
 * The call of the record around it: Start call while there is none, "Call in progress · Join" while one goes on, and
 * the call itself while the page joins it at the record's `?call=join` address. `function` is the API function whose
 * socket admits the member, as `joinCall` takes it, with `query` its parameters, such as `{ meeting: '{{id}}' }`.
 */
export type CallProps = Styled & {
  /** The API function whose socket admits the member to the record's call, as in `functions/<function>.ts`. */
  function: string
  /** The socket's query parameters, their `{{path}}` slots filled from the record around it, such as `{ phone_call: '{{id}}' }`. */
  query?: Record<string, string | number | boolean | null>
  /** Names by the member the function admits them as, such as `{ caller: 'Caller' }`; the signed-in person reads as their own name. */
  names?: Record<string, string>
  /** The name of any other member; the member itself when omitted. */
  others?: string
}

export const Call = defineBlock<CallProps>('Call', false)

import { HttpProblem, notFound } from '../problem'
import type { Session } from '../types'
import type { ApiFunction } from './define-function'
import { invokeFunction } from './invoke-function'
import { protectedContext, publicContext, runCall, type FunctionContextInput } from './function-context'
import { functionGate, requireCaller, type FunctionAccess } from './function-gate'
import type { FunctionRecords } from './records'
import { noDocuments, type FunctionDocuments } from '../documents/function-documents'

/**
 * Calls one of the app's functions in process as `session`, as its route answers a request with their token: through
 * its gate, a 403 problem for a caller it refuses, with the same context. `request` is what the function gets, its path
 * relative to the function, its headers naming where the call came from for the audit of a reveal.
 */
export type FunctionCalls = (name: string, request: Request, session: Session) => Promise<Response>

export type FunctionCallsInput = FunctionContextInput & {
  functions: Record<string, ApiFunction>
  /** The app's roles and default access, which decide who may call a protected function (see `functionGate`). */
  access: FunctionAccess
  records: (session: Session) => FunctionRecords
  /** The app's documents as a caller; without them, drawing one rejects. */
  documents?: (session: Session) => FunctionDocuments
  /** After a call ended, its writes through `db` committed: has the change dispatcher deliver them now. */
  wake: () => void
}

// A call in process has no connection to upgrade, as a request that asks for no WebSocket has none.
const noSocket = () => {
  throw new HttpProblem(426, 'upgrade-required', 'Upgrade Required', 'Open this function with a WebSocket', {}, { upgrade: 'websocket' })
}

/** `FunctionCalls` over the app's functions: a name it has no function for is a 404 problem. */
export const functionCalls = (input: FunctionCallsInput): FunctionCalls => {
  const gates = Object.fromEntries(Object.entries(input.functions).map(([name, fn]) => [name, functionGate(name, fn.options, input.access)]))
  return (name, request, session) => {
    const fn = Object.hasOwn(input.functions, name) ? input.functions[name] : undefined
    if (!fn) return Promise.reject(notFound(`There is no function "${name}"`))
    return runCall(fn, `${request.method} ${name}`, input.wake, async () => {
      const caller = { session, records: input.records(session), documents: (input.documents ?? noDocuments)(session) }
      if (fn.options.public) return invokeFunction(name, fn, request, await publicContext(input, name, async () => caller, noSocket, request.headers))
      await requireCaller(name, gates[name]!, fn.options, session)
      return invokeFunction(name, fn, request, await protectedContext(input, name, caller, request.headers, noSocket), input.access)
    })
  }
}

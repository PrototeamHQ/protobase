import { badRequest } from '../problem'
import { isApp, readInput, type ApiFunction, type FunctionContext, type FunctionHandler, type KeyFunctionContext, type PublicFunctionContext } from './define-function'
import { onTarget, type FunctionAccess } from './on-target'

export const refuseTargetSocket = (): never => {
  throw badRequest('invalid-socket-target', 'A targeted function cannot open a socket')
}

/** Calls a function's handler or app with its request and context; anything but a Response is an error. */
export const invokeFunction = async (name: string, fn: ApiFunction, request: Request, context: PublicFunctionContext | FunctionContext | KeyFunctionContext, access?: FunctionAccess) => {
  const { handler } = fn
  if (!fn.options.public && fn.options.target) {
    if (!('session' in context) || typeof handler !== 'function') throw new Error(`The function "${name}" needs a signed-in caller and a handler`)
    const { target, capability } = fn.options
    const input = await readInput(request, fn.schemas!)
    const body = input.body
    const key = body && typeof body === 'object' && Object.hasOwn(body, target) ? Reflect.get(body, target) : undefined
    return onTarget(access, context.session, capability!, key, context.db, async (db, records) => {
      const caller = async () => ({ session: context.session, documents: context.documents, records })
      const response = await handler(request, { ...context, ...input, db, records, caller, acceptWebSocket: refuseTargetSocket })
      if (!(response instanceof Response)) throw new Error(`The function "${name}" returned no Response`)
      return response
    })
  }
  const response: unknown = isApp(handler) ? await handler.fetch(request, context as FunctionContext) : await (handler as FunctionHandler)(request, context as FunctionContext)
  if (!(response instanceof Response)) throw new Error(`The function "${name}" returned no Response`)
  return response
}

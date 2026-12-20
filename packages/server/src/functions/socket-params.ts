import { badRequest } from '../problem'
import type { ApiFunction } from './define-function'
import type { SocketParams } from './socket-ticket'
import { validateAsync } from './validate'

const isParams = (value: unknown): value is SocketParams =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.values(value).every((param) => typeof param === 'string')

/**
 * The parameters a socket ticket of `fn` seals, checked against the function's declared query schema as its socket
 * would check them, so a ticket opens only a socket that takes them. Each is a string, as a URL's query gives it. A
 * function without a query schema takes none. Refused ones are a 400 problem: `invalid-params`, listing each issue by field.
 */
export const socketParams = async (name: string, fn: ApiFunction, given: unknown = {}): Promise<SocketParams> => {
  if (!isParams(given)) throw badRequest('invalid-params', 'A socket\'s params are an object of strings, by name')
  const schema = fn.schemas?.query
  if (!schema) {
    if (Object.keys(given).length > 0) throw badRequest('invalid-params', `${name} declares no params: give its query schema to take some`)
    return given
  }
  await validateAsync(schema, given, 'invalid-params')
  return given
}

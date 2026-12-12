import { badRequest } from '../problem'
import { invalid, type StandardSchema } from './validate'

/**
 * The request's JSON body, checked against `schema` when one is given. A body that is no JSON is a 400 `malformed-json`
 * problem, one the schema refuses a 400 `invalid-body` problem listing each issue by field.
 */
export async function readJson(request: Request): Promise<unknown>
export async function readJson<Output>(request: Request, schema: StandardSchema<Output>): Promise<Output>
export async function readJson(request: Request, schema?: StandardSchema) {
  const text = await request.text()
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch (error) {
    if (error instanceof SyntaxError) throw badRequest('malformed-json', 'The request body is not valid JSON')
    throw error
  }
  if (!schema) return body
  const result = await schema['~standard'].validate(body)
  if (result.issues) throw invalid(result.issues, 'invalid-body')
  return result.value
}

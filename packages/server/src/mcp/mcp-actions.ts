import { generateField } from '../ai/generate-route'
import { runCreateAction } from '../create-action'
import type { FunctionRequest, ToolActions } from '../assistant/actions/tool-actions'
import { functionAnswer, thrownAnswer } from '../assistant/actions/function-answer'
import { toolKey } from '../assistant/records'
import type { Deps } from '../deps'
import type { FunctionCalls } from '../functions/function-calls'
import type { Meta } from '../meta'
import type { Session } from '../types'

export type McpActionsInput = {
  deps: Deps
  meta: Pick<Meta, 'forCaller'>
  calls: FunctionCalls
  session: Session
  /** The languages the client's request accepts, best first, which the app's texts are picked in. */
  preferred: readonly string[]
  /** The MCP request, whose origin a function's request takes and whose client headers its audit names. */
  request: Request
}

// Where the call came from, for the audit of what the function reveals
const originHeaders = ['user-agent', 'x-forwarded-for']

// The request a function's route would get, its path relative to the function: a read's query, or a call's JSON body
const functionRequest = (origin: Request, input: FunctionRequest) => {
  const url = new URL('/', origin.url)
  const headers = new Headers(originHeaders.flatMap((name) => (origin.headers.has(name) ? [[name, origin.headers.get(name)!]] : [])))
  if (input.method === 'GET') {
    url.search = new URLSearchParams(input.query).toString()
    return new Request(url, { method: 'GET', headers })
  }
  headers.set('content-type', 'application/json')
  return new Request(url, { method: 'POST', headers, body: JSON.stringify(input.body) })
}

/** The caller's actions over MCP, as `/api/meta` serves them in their language, run as they would run them in the app. */
export const mcpActions = ({ deps, meta, calls, session, preferred, request }: McpActionsInput): ToolActions => ({
  catalog: async () => {
    const { body } = await meta.forCaller(session, preferred)
    const models = body.resources.filter((model) => body.permissions[model.name]?.read)
    const names = new Set(models.map((model) => model.name))
    return { models, views: body.views.filter((view) => names.has(view.resource)), permissions: body.permissions, dialogs: body.dialogs ?? [], ...(body.texts && { texts: body.texts }) }
  },
  call: (name, input) => calls(name, functionRequest(request, input), session).then((response) => functionAnswer(name, response), thrownAnswer),
  targetOf: (name) => deps.targets?.get(name)?.name,
  generate: (resource, input, action, etag) => {
    const { entry, key } = toolKey(deps, resource, input)
    return generateField(deps, entry, session, key, { action }, new AbortController().signal, etag)
  },
  create: async (resource, input, action, inputs) => {
    const { entry, key } = toolKey(deps, resource, input)
    const created = await runCreateAction(deps, entry, session, key, { action, inputs })
    return { resource: created.entry.name, record: created.record, etag: created.etag }
  },
})

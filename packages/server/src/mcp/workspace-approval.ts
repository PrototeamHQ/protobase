import { createRequestStateCodec, isSpecType, type InputRequiredResult, type ServerContext } from '@modelcontextprotocol/server'
import { approvalLifetime, withApprovalKey } from './mcp-approval-store'
import { canonicalJson } from './mcp-call-hash'

type Route = { connection: string; origin: string; endpoint: string; name: string; args: Record<string, unknown> }
type Continuation = { key: string; state: string }

// A standard tool can ask for an approval form. Never relay other requests such as sampling or listing roots.
const approvalKeyOf = (result: InputRequiredResult) => {
  const entries = Object.entries(result.inputRequests ?? {})
  if (entries.length !== 1) return
  const [key, request] = entries[0]!
  if (!isSpecType.ElicitRequest(request) || !isSpecType.ElicitRequestFormParams(request.params)) return
  const fields = request.params.requestedSchema.properties
  if (Object.keys(fields).length === 1 && fields.approve?.type === 'boolean') return key
}

// The signed wrapper only routes the answer. The app checks and consumes its own original state.
// The codec binds the route without putting the connection id or arguments in the readable payload.
export const workspaceApprovals = (secret: () => Promise<string>) => {
  const open = withApprovalKey(secret, (key) => (route: Route) => createRequestStateCodec<Continuation>({
    key, ttlSeconds: approvalLifetime / 1000, bind: () => canonicalJson(['mcp.workspace', route]),
  }))
  return {
    wrap: async (route: Route, ctx: ServerContext, result: InputRequiredResult): Promise<InputRequiredResult> => {
      const key = approvalKeyOf(result)
      if (!key || typeof result.requestState !== 'string') throw new Error('Expected an approval form with state')
      const codec = (await open())(route)
      const requestState = await codec.mint({ key, state: result.requestState }, ctx)
      return { resultType: 'input_required', inputRequests: result.inputRequests, requestState }
    },
    answer: async (route: Route, ctx: ServerContext) => {
      const state = ctx.mcpReq.requestState()
      const responses = ctx.mcpReq.inputResponses
      if (state === undefined && responses === undefined) return {}
      if (typeof state !== 'string' || !responses) return
      const codec = (await open())(route)
      const prior = await codec.verify(state, ctx).catch(() => undefined)
      if (!prior || !Object.hasOwn(responses, prior.key)) return
      return { requestState: prior.state, inputResponses: { [prior.key]: responses[prior.key] } }
    },
  }
}

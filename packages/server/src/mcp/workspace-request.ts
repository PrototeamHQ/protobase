import {
  CLIENT_CAPABILITIES_META_KEY, CLIENT_INFO_META_KEY, PROTOCOL_VERSION_META_KEY,
  isCallToolResult, isInputRequiredResult, isJSONRPCErrorResponse, isJSONRPCResultResponse, isJsonContentType,
  type CallToolResult, type InputRequiredResult,
} from '@modelcontextprotocol/server'
import type { Locale } from '@protobase/schema/internal'
import { pinnedRequest, type PinnedInit } from '../webhooks/table/pinned-request'
import { readLimited } from '../webhooks/table/read-limited'

// The per-request revision carries the approval question and answer in tools/call itself.
const protocol = '2026-07-28'
const maxBytes = 4 * 1024 * 1024
const timeoutMs = 15_000

type Call = {
  endpoint: string
  token: string
  name: string
  args: Record<string, unknown>
  answer: { requestState?: string; inputResponses?: Record<string, unknown> }
  forms: boolean
  locale: Locale
  signal: AbortSignal
}

const failure = (text: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text }] })

// Only the tool's answer crosses the boundary. The outer SDK supplies its own protocol and server metadata.
const readResult = async (response: Response): Promise<CallToolResult | InputRequiredResult> => {
  if (![200, 400, 401, 403].includes(response.status) || !isJsonContentType(response.headers.get('content-type'))) {
    await response.body?.cancel()
    throw new Error('No MCP response')
  }
  const bytes = await readLimited(response, maxBytes + 1)
  if (bytes.length > maxBytes) throw new Error('MCP response too large')
  const body = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const message: unknown = JSON.parse(body)
  // A workspace challenge belongs to that app alone. Never challenge the outer connection with it.
  if (response.status === 401 || response.status === 403) return failure(body)
  if (isJSONRPCErrorResponse(message) && message.id === 1) return failure(JSON.stringify(message.error))
  if (response.status !== 200 || !isJSONRPCResultResponse(message) || message.id !== 1) throw new Error('Invalid MCP response')
  const result = message.result
  if (isInputRequiredResult(result)) return result
  if (result.resultType !== 'complete' || !isCallToolResult(result)) throw new Error('Invalid MCP tool result')
  const { _meta, resultType, ...answer } = result
  return answer
}

// Also require a fetch-based transport to omit ambient credentials and refuse redirects.
export type WorkspaceSend = (url: string, init: PinnedInit & { body: string; credentials: 'omit'; redirect: 'error' }) => Promise<Response>

/** A single request to a public address, pinned through TLS. No redirect, retry, cookie or incoming header. */
export const workspaceRequest = async ({ endpoint, token, name, args, answer, forms, locale, signal }: Call, send: WorkspaceSend = pinnedRequest) => {
  const response = await send(endpoint, {
    method: 'POST', credentials: 'omit', redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
    headers: {
      authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream',
      'accept-language': locale, 'mcp-method': 'tools/call', 'mcp-name': name, 'mcp-protocol-version': protocol,
    },
    body: JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: {
        name, arguments: args, ...answer,
        _meta: {
          [PROTOCOL_VERSION_META_KEY]: protocol,
          [CLIENT_INFO_META_KEY]: { name: 'protobase', version: '1.0.0' },
          [CLIENT_CAPABILITIES_META_KEY]: forms ? { elicitation: { form: {} } } : {},
        },
      },
    }),
  })
  return readResult(response)
}

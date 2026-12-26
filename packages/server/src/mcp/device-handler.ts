import { createMcpHandler } from '@modelcontextprotocol/server'
import { accountPath } from '@protobase/schema'
import { APIError } from 'better-auth/api'
import type { AdminAuth } from '../better-auth/create-auth'
import { providerOf, verificationOf } from '../better-auth/device-sign-in'
import { admitDevice } from '../better-auth/mcp-device/admission'
import { deviceRequest, verifyDeviceProof } from '../better-auth/mcp-device/proof'
import type { AuthContext } from '../better-auth/organizations/store'
import type { SingleUse } from '../limits/single-use'
import { forbidden, unauthorized } from '../problem'
import type { Authenticator, Session, TenantValue } from '../types'
import type { McpHandlerInput } from './mcp-handler'

type Input = {
  auth: AdminAuth
  authenticate: Authenticator & { deviceTenant?: () => Promise<TenantValue | undefined> }
  server: McpHandlerInput['server']
  tools: (session: Session) => { name: string }[]
  used: SingleUse
}

/** Separate from bearer authentication. Nothing from the HTTP envelope is forwarded to the tool. */
export const deviceHandler = ({ auth, authenticate, server, tools, used }: Input) => {
  const { resource, devices } = auth.mcp!
  const endpoint = resource + '/device'
  const address = new URL(endpoint)
  const invalid = () => unauthorized('Expected a fresh MCP device proof for this request')
  const tenant = authenticate.deviceTenant
  if (!devices || !tenant) throw new Error('MCP devices need the app authenticator and device settings')
  return async (request: Request) => {
    const header = request.headers.get('authorization')
    const host = request.headers.get('host')
    // A proxy can terminate TLS. Only the configured HTTPS address is a valid proof audience.
    const incoming = new URL(request.url)
    if (incoming.host !== address.host || (host && host !== address.host) || incoming.pathname !== address.pathname || /[?#]/.test(request.url) || !header?.startsWith('Device ')) throw invalid()
    const parsed = deviceRequest.safeParse(await request.json().catch(() => null))
    if (!parsed.success || !devices.providers.includes(parsed.data.provider)) throw invalid()
    const input = parsed.data
    const context = await auth.$context as unknown as AuthContext
    const provider = providerOf(context, input.provider)
    const verification = provider && verificationOf(provider)
    if (!verification) throw invalid()
    const verified = await verifyDeviceProof(header.slice(7), verification, { workspace: devices.workspace, endpoint }, input, used)
    if (!verified) throw invalid()
    const admitted = await admitDevice(auth, context, input, verified.proof, verified.consume, await tenant()).catch((error: unknown) => {
      if (error instanceof APIError) {
        if (error.status === 'UNAUTHORIZED') throw invalid()
        throw forbidden('device-refused', 'This MCP device cannot sign in.')
      }
      throw error
    })
    const headers = { 'cache-control': 'private, no-store' }
    if ('pending' in admitted) {
      const url = new URL(`${accountPath}/devices`, auth.issuer).href
      return Response.json({ status: 'pending', challenge: admitted.pending, url }, { headers, status: 202 })
    }
    const { session } = admitted
    if (input.operation !== 'call') return Response.json({ status: 'active', tools: tools(session).map(({ name }) => name) }, { headers })
    // A single SDK command, with the same schema validation and approval rules. Without elicitation or approval
    // responses the server refuses every change that needs approval, including inside a custom tool.
    const handler = createMcpHandler(() => server(session, new Request(endpoint)), { legacy: 'stateless' })
    const result = await handler.fetch(new Request(endpoint, {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json', 'mcp-protocol-version': '2025-11-25' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: input.tool, arguments: input.arguments } }),
    }), { authInfo: { token: '', clientId: session.client!.id, scopes: session.client!.scopes, resource: new URL(resource) } })
    result.headers.set('cache-control', headers['cache-control'])
    return result
  }
}

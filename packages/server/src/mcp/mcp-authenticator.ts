import type { BetterAuthAuthenticator } from '../better-auth/authenticator'
import type { AdminOptions } from '../admin-options'
import type { Authenticator } from '../types'
import { isMcpWrites } from './mcp-writes'

const hasPermissions = (authenticate: Authenticator): authenticate is BetterAuthAuthenticator => typeof (authenticate as Partial<BetterAuthAuthenticator>).forPermission === 'function'

// Anything else, such as `'false'`, `null` or `{ enabled: false }`, would serve the endpoint as if `options.mcp` were unset.
const isMcpOptions = (options: unknown) =>
  options === undefined ||
  options === false ||
  (typeof options === 'object' && options !== null && !Array.isArray(options) && Object.entries(options).every(([name, value]) => value === undefined || (name === 'sql' && typeof value === 'boolean') || (name === 'writes' && isMcpWrites(value)) || (name === 'tools' && Array.isArray(value)) || (name === 'instructions' && typeof value === 'string')))

/**
 * The authenticator of the MCP endpoint's tokens, when MCP is on (`auth.mcp`); none when the host serves its
 * own (`options.mcp: false`). Stops the server at startup when `options.mcp` is neither `false` nor
 * `{ sql?: boolean; writes?: boolean | { resources?: string[]; rolesWithoutApproval?: string[] }; tools?: AssistantTool[]; instructions?: string }`, when it is set without MCP, or when `authenticate` cannot verify MCP access.
 */
export const mcpAuthenticator = (authenticate: Authenticator, mcp: { resource: string } | undefined, options: AdminOptions['mcp']) => {
  if (!isMcpOptions(options)) throw new Error('options.mcp takes false or { sql?: boolean, writes?: boolean | { resources?: [<resource>, ...], rolesWithoutApproval?: [<role>, ...] }, tools?: [<tool>, ...], instructions?: string }')
  if (options === false) return undefined
  if (options && !mcp) throw new Error('mcpEndpoint needs auth.mcp in protobase.config.ts')
  if (!mcp) return undefined
  if (!hasPermissions(authenticate)) throw new Error("MCP needs the app's own authenticator, whose forPermission verifies MCP access: leave `authenticate` a module of your own out of protobase.config.ts")
  return authenticate.forPermission('mcp', mcp.resource)
}

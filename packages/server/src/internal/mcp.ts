// The parts of an MCP endpoint that need the MCP SDK, for a host building its own. Apart from the other host helpers, so
// a server loads the SDK with its first MCP request.
export { mcpServer } from '../mcp/mcp-server'
export { mcpGate, sessionOf } from '../mcp/mcp-gate'
export { mcpHandler } from '../mcp/mcp-handler'
export { mcpApprovals } from '../mcp/mcp-approval-store'

import { memorySingleUse } from '../../limits/testing/memory-single-use'
import { mcpApprovals } from '../mcp-approval-store'

/** The approvals of an MCP server under test: a fixed secret, and nonces claimed in this process. */
export const testApprovals = () => mcpApprovals({ secret: async () => 'test-secret-test-secret-test-secret-1234', used: memorySingleUse() })

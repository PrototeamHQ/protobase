import { getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/server'
import { expect, it } from 'vitest'
import { resourceMetadataUrl } from './addresses'

it('finds a resource\'s metadata where the MCP SDK does', () => {
  for (const resource of ['https://app.example.com', 'https://app.example.com/api/mcp', 'https://app.example.com:8443/api/mcp/', 'https://app.example.com/a%20b?tenant=1#part']) {
    expect(resourceMetadataUrl(new URL(resource)).href).toBe(getOAuthProtectedResourceMetadataUrl(new URL(resource)))
  }
})

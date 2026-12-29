import { describe, expect, it } from 'vitest'
import { settingsStoreNames } from '@protobase/server/internal'
import { countRevivedRows } from './revival-rows'

describe('rows that need confirmation when MCP returns', () => {
  const names = settingsStoreNames({ mcp: true, tables: { prefix: 'app_' } })
  const revived = [{ module: 'mcp', step: 1, tables: {} }] as const
  const withRows = (...tables: string[]) => countRevivedRows(names, revived, async (table) => tables.includes(table.name) ? 1 : 0)

  it('passes with only the server registration', async () => {
    expect(await withRows('app_oauth_resource')).toEqual([])
  })

  it.each(['oauth_client', 'oauth_client_resource', 'oauth_consent', 'oauth_access_token', 'oauth_refresh_token'])('still reports %s alone with the registration', async (table) => {
    expect(await withRows('app_oauth_resource', `app_${table}`)).toEqual([{ module: 'mcp', found: `app_${table} 1` }])
  })
})

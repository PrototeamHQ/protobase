import { describe, expect, it } from 'vitest'
import { parseParameters, statementsOf } from './postgres-log'

const line = (pid: number, user: string, kind: string, text: string) => `172.18.0.3 2026-12-11 03:14:52.923 UTC [${pid}] ${user}@postgres ${kind}:  ${text}`

describe("the statements a role ran, from Postgres's log", () => {
  it('reads quoted values, doubled quotes and NULL', () => {
    expect(parseParameters(`$1 = 'it''s', $2 = NULL, $3 = '{"a": "b, c"}'`)).toEqual(["it's", null, '{"a": "b, c"}'])
  })

  it('refuses parameters it cannot read', () => {
    expect(() => parseParameters(`$1 = 'a', $3 = 'b'`)).toThrow('Unreadable parameters')
  })

  it("keeps each execute with its parameters and each simple query, of the role alone, in the server's order", () => {
    const lines = [
      line(1, 'supabase_auth_admin', 'LOG', 'duration: 0.8 ms  parse s1: SELECT 1 WHERE $1'),
      line(1, 'supabase_auth_admin', 'LOG', 'duration: 0.7 ms  bind s1: SELECT 1 WHERE $1'),
      line(1, 'supabase_auth_admin', 'DETAIL', `Parameters: $1 = 'bound'`),
      line(1, 'supabase_auth_admin', 'LOG', 'duration: 0.1 ms  execute s1: SELECT 1 WHERE $1'),
      line(2, 'supabase_admin', 'LOG', 'duration: 0.1 ms  statement: select 2'),
      line(1, 'supabase_auth_admin', 'DETAIL', `Parameters: $1 = 'executed'`),
      line(1, 'supabase_auth_admin', 'LOG', 'duration: 0.1 ms  statement: begin'),
      line(1, 'supabase_auth_admin', 'LOG', 'duration: 0.1 ms  execute <unnamed>: INSERT INTO t'),
      '\tVALUES (1)',
      line(1, 'supabase_auth_admin', 'LOG', 'duration: 0.1 ms  statement: deallocate "pgx_0"'),
    ]
    expect(statementsOf(lines, 'supabase_auth_admin')).toEqual([
      { sql: 'SELECT 1 WHERE $1', params: ['executed'] },
      { sql: 'begin', params: [] },
      { sql: 'INSERT INTO t\nVALUES (1)', params: [] },
    ])
  })
})

import { describe, expect, it } from 'vitest'
import { composeFile } from './local-database'

describe('composeFile', () => {
  it('runs Postgres 18 with the role, password and database of the URL on its port', () => {
    const file = composeFile(new URL('postgres://protobase:pass%40word@localhost:55433/erp'))
    expect(file).toContain('image: postgres:18')
    expect(file).toContain('command: postgres -c wal_level=logical')
    expect(file).toContain("- '55433:5432'")
    expect(file).toContain('POSTGRES_USER: protobase\n')
    expect(file).toContain('POSTGRES_PASSWORD: pass@word\n')
    expect(file).toContain('POSTGRES_DB: erp\n')
    expect(file).toContain("['CMD', 'pg_isready', '-h', '127.0.0.1', '-U', 'protobase', '-d', 'erp']")
  })

  // A health check that times out in a shell leaves pg_isready to Postgres as PID 1, whose exit code 2 then restarts
  // every backend: an init process reaps it, the exec form has no shell, and 5 s outlasts pg_isready's own 3 s.
  it('checks health without handing an orphaned pg_isready to Postgres', () => {
    const file = composeFile(new URL('postgres://protobase:pass@localhost:55432/erp'))
    expect(file).toContain('    init: true\n')
    expect(file).not.toContain('CMD-SHELL')
    expect(file).toContain('    timeout: 5s\n')
  })
})

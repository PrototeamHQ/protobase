import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { useProjectPostgres } from './command-database'

// The paths that start no PostgreSQL; packages/cli/tests/dev/dev-own-postgres.portable.test.ts runs the others.
describe('useProjectPostgres', () => {
  const projectDir = mkdtempSync(path.join(tmpdir(), 'protobase-command-database-'))
  afterAll(() => rmSync(projectDir, { recursive: true, force: true }))
  const written: string[] = []
  const out = (text: string) => written.push(text)

  it('changes nothing in a project without .protobase/postgres, so a missing DATABASE_URL still fails', async () => {
    const saved = process.env.DATABASE_URL
    delete process.env.DATABASE_URL
    const stop = await useProjectPostgres(projectDir, out)
    expect(process.env.DATABASE_URL).toBeUndefined()
    expect(stop()).toBeUndefined()
    expect(written).toEqual([])
    if (saved !== undefined) process.env.DATABASE_URL = saved
  })

  it('keeps a DATABASE_URL that is set', async () => {
    const saved = process.env.DATABASE_URL
    process.env.DATABASE_URL = 'postgres://elsewhere/app'
    await useProjectPostgres(projectDir, out)
    expect(process.env.DATABASE_URL).toBe('postgres://elsewhere/app')
    if (saved === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = saved
  })
})

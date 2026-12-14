import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { readsDatabaseUrl, stopOnEnd, useProjectPostgres } from './command-database'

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

describe('readsDatabaseUrl', () => {
  it('holds for a command reading DATABASE_URL, and not for one given a connection string or another variable', () => {
    expect(readsDatabaseUrl([], undefined)).toBe(true)
    expect(readsDatabaseUrl(['create', 'ada@example.com'], undefined)).toBe(true)
    expect(readsDatabaseUrl([], 'DATABASE_URL')).toBe(true)
    expect(readsDatabaseUrl(['postgres://elsewhere/app'], undefined)).toBe(false)
    expect(readsDatabaseUrl(['postgresql://elsewhere/app', 'public'], undefined)).toBe(false)
    expect(readsDatabaseUrl([], 'OTHER_DATABASE_URL')).toBe(false)
  })
})

describe('stopOnEnd', () => {
  it('stops once, when the command ends, and then no longer listens for the exit or a signal', () => {
    const stop = vi.fn()
    const exitListeners = process.listenerCount('exit')
    const end = stopOnEnd(stop)
    expect(process.listenerCount('exit')).toBe(exitListeners + 1)
    end()
    end()
    expect(stop).toHaveBeenCalledTimes(1)
    expect(process.listenerCount('exit')).toBe(exitListeners)
  })

  it('stops on SIGTERM, leaving the signal to what else in the process handles it', () => {
    const stop = vi.fn()
    const other = vi.fn()
    process.on('SIGTERM', other)
    stopOnEnd(stop)
    process.emit('SIGTERM', 'SIGTERM')
    process.off('SIGTERM', other)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(other).toHaveBeenCalledTimes(1)
  })
})

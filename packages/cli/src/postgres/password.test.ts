import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { keptPassword } from './password'

describe('keptPassword', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'protobase-password-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('makes a password on first use, readable by its owner alone, and reads it back after', () => {
    const file = path.join(dir, 'postgres', 'password')
    const password = keptPassword(file)
    expect(password).toMatch(/^[A-Za-z0-9_-]{32}$/)
    expect(readFileSync(file, 'utf8')).toBe(`${password}\n`)
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(keptPassword(file)).toBe(password)
  })
})

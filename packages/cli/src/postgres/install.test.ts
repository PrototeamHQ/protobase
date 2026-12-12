import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installPostgres, matchesIntegrity } from './install'
import { programPath } from './program'

const integrityOf = (bytes: Uint8Array) => `sha512-${createHash('sha512').update(bytes).digest('base64')}`

// A tarball laid out as the @embedded-postgres packages are: package/native with bin and lib, for `platform`; the Linux
// packages also list the links of their shared libraries in native/pg-symlinks.json.
const packageTarball = (dir: string, platform: NodeJS.Platform) => {
  const native = path.join(dir, 'package', 'native')
  mkdirSync(path.join(native, 'bin'), { recursive: true })
  mkdirSync(path.join(native, 'lib'), { recursive: true })
  writeFileSync(programPath(path.join(native, 'bin'), 'pg_ctl', platform), '#!/bin/sh\n', { mode: 0o755 })
  writeFileSync(path.join(native, 'lib', 'libpq.so.5.18'), 'libpq')
  if (platform === 'linux') writeFileSync(path.join(native, 'pg-symlinks.json'), JSON.stringify([{ source: 'native/lib/libpq.so.5.18', target: 'native/lib/libpq.so.5' }]))
  writeFileSync(path.join(dir, 'package', 'package.json'), '{}')
  execFileSync('tar', ['-czf', 'package.tgz', 'package'], { cwd: dir })
  return new Uint8Array(readFileSync(path.join(dir, 'package.tgz')))
}

describe('installPostgres', () => {
  let dir: string
  let bytes: Uint8Array<ArrayBuffer>
  let requests: string[]
  const tarball = 'https://registry.example/@embedded-postgres/linux-x64/-/linux-x64-18.6.0.tgz'
  const serve = (status = 200) => async (url: string | URL | Request) => {
    requests.push(String(url))
    return new Response(status === 200 ? bytes : null, { status })
  }
  const install = (options: { integrity?: string; status?: number; platform?: NodeJS.Platform } = {}) =>
    installPostgres(path.join(dir, 'postgres'), {
      platform: options.platform ?? process.platform,
      source: { name: '@embedded-postgres/linux-x64', tarball, integrity: options.integrity ?? integrityOf(bytes) },
      fetch: serve(options.status) as typeof fetch,
    })
  const packageFor = (platform: NodeJS.Platform) => (bytes = packageTarball(mkdtempSync(path.join(dir, 'source-')), platform))

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'protobase-postgres-install-'))
    packageFor(process.platform)
    requests = []
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('downloads the package once, unpacks its native folder into place, and keeps it after', async () => {
    const bin = await install()
    expect(bin).toBe(path.join(dir, 'postgres', 'bin'))
    expect(existsSync(programPath(bin, 'pg_ctl', process.platform))).toBe(true)
    expect(await install()).toBe(bin)
    expect(requests).toEqual([tarball])
    expect(readdirSync(dir).filter((name) => name.endsWith('.partial'))).toEqual([])
  })

  // Windows makes symbolic links only with rights a user seldom has; its packages list none.
  it.skipIf(process.platform === 'win32')('makes the library links a Linux package lists', async () => {
    packageFor('linux')
    await install({ platform: 'linux' })
    expect(readlinkSync(path.join(dir, 'postgres', 'lib', 'libpq.so.5'))).toBe('libpq.so.5.18')
  })

  it('refuses a download that does not match its integrity, leaving nothing behind', async () => {
    await expect(install({ integrity: integrityOf(new TextEncoder().encode('other')) })).rejects.toThrow('does not match its npm integrity')
    expect(readdirSync(dir).filter((name) => !name.startsWith('source-'))).toEqual([])
  })

  it('fails on a download the registry refuses', async () => {
    await expect(install({ status: 404 })).rejects.toThrow(`${tarball} answered 404`)
  })
})

describe('matchesIntegrity', () => {
  it('checks bytes against an npm sha512 integrity', () => {
    const bytes = new TextEncoder().encode('tarball')
    expect(matchesIntegrity(bytes, integrityOf(bytes))).toBe(true)
    expect(matchesIntegrity(new TextEncoder().encode('other'), integrityOf(bytes))).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { postgresPackage, postgresVersion } from './release'

describe('postgresPackage', () => {
  it('names the package of each machine, at the pinned version, with its npm integrity', () => {
    for (const [platform, arch, machine] of [
      ['linux', 'x64', 'linux-x64'],
      ['linux', 'arm64', 'linux-arm64'],
      ['darwin', 'x64', 'darwin-x64'],
      ['darwin', 'arm64', 'darwin-arm64'],
      ['win32', 'x64', 'windows-x64'],
    ] as const) {
      const pkg = postgresPackage(platform, arch)
      expect(pkg.name).toBe(`@embedded-postgres/${machine}`)
      expect(pkg.tarball).toBe(`https://registry.npmjs.org/@embedded-postgres/${machine}/-/${machine}-${postgresVersion}.tgz`)
      expect(pkg.integrity).toMatch(/^sha512-[A-Za-z0-9+/]{86}==$/)
    }
  })

  it('gives Windows on arm64 the x64 build, which it emulates', () => {
    expect(postgresPackage('win32', 'arm64').name).toBe('@embedded-postgres/windows-x64')
  })

  it('fails on a machine no build is made for, pointing at DATABASE_URL', () => {
    expect(() => postgresPackage('freebsd', 'x64')).toThrow('there is no PostgreSQL build for freebsd-x64: set DATABASE_URL to a Postgres database of yours')
  })
})

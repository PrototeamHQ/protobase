import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { programPath } from './program'
import { postgresPackage, postgresVersion, type PostgresPackage } from './release'

export type InstallOptions = {
  platform?: string
  arch?: string
  /** The package to install, the one pinned for the machine by default; tests hand it one of their own. */
  source?: PostgresPackage
  fetch?: typeof fetch
  /** Hears that the download starts, once per install. */
  onDownload?: (message: string) => void
}

/** Whether `bytes` are the tarball npm lists, by its sha512 integrity. */
export const matchesIntegrity = (bytes: Uint8Array, expected: string) => `sha512-${createHash('sha512').update(bytes).digest('base64')}` === expected

// Windows has had tar since Windows 10; elsewhere it is on PATH.
const tarProgram = (platform: string) => (platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar')

// npm tarballs hold no symlinks, so the Linux packages list the shared libraries' links in native/pg-symlinks.json,
// which their install script makes; each is made relative, as that script makes it.
const makeSymlinks = (packageDir: string) => {
  const listFile = path.join(packageDir, 'native', 'pg-symlinks.json')
  if (!existsSync(listFile)) return
  const links = JSON.parse(readFileSync(listFile, 'utf8')) as { source: string; target: string }[]
  for (const { source, target } of links) {
    const targetPath = path.join(packageDir, target)
    symlinkSync(path.relative(path.dirname(targetPath), path.join(packageDir, source)), targetPath)
  }
}

/**
 * Installs the pinned PostgreSQL into `dir`, which then holds its bin, lib and share folders, unless it is there
 * already, and returns its bin folder. The tarball must match the integrity pinned for it; it is unpacked into a folder
 * of its own beside `dir` and only then renamed into place, so installs side by side or one cut off never leave half a
 * PostgreSQL in `dir`.
 */
export const installPostgres = async (dir: string, { platform = process.platform, arch = process.arch, source, fetch: download = fetch, onDownload }: InstallOptions = {}) => {
  const bin = path.join(dir, 'bin')
  if (existsSync(programPath(bin, 'pg_ctl', platform))) return bin
  const pkg = source ?? postgresPackage(platform, arch)
  onDownload?.(`Downloading PostgreSQL ${postgresVersion.split('-')[0]} from ${pkg.name}, once...`)
  const response = await download(pkg.tarball)
  if (!response.ok) throw new Error(`${pkg.tarball} answered ${response.status}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (!matchesIntegrity(bytes, pkg.integrity)) throw new Error(`the PostgreSQL download ${pkg.tarball} does not match its npm integrity ${pkg.integrity}`)

  const staging = `${dir}.${randomBytes(6).toString('hex')}.partial`
  mkdirSync(staging, { recursive: true })
  try {
    writeFileSync(path.join(staging, 'postgres.tgz'), bytes)
    execFileSync(tarProgram(platform), ['-xzf', 'postgres.tgz', 'package/native'], { cwd: staging, stdio: 'ignore' })
    makeSymlinks(path.join(staging, 'package'))
    moveIntoPlace(path.join(staging, 'package', 'native'), dir, platform)
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
  return bin
}

// Another install that finished first leaves `dir` in place, which the rename then refuses: theirs is as good.
const moveIntoPlace = (from: string, dir: string, platform: string) => {
  try {
    renameSync(from, dir)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    const taken = code === 'ENOTEMPTY' || code === 'EEXIST' || code === 'EPERM'
    if (!taken || !existsSync(programPath(path.join(dir, 'bin'), 'pg_ctl', platform))) throw error
  }
}

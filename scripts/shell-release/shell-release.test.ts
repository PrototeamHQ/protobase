import { generateKeyPairSync, verify } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { releaseStatementContext } from '@protobase/schema/internal'
import { nativeFingerprint } from '@protobase/server/mobile-release'
import { readShellFiles, shellRelease, shellReleaseAppId } from './shell-release'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const native = { '@capacitor/core': '8.5.3', '@protobase/mobile': 'native-20' }
const encode = (text: string) => new TextEncoder().encode(text)
const shell = (manifest: object, page = '<!doctype html><html><head></head>') => [
  { href: 'index.html', content: encode(page) },
  { href: 'assets/app-abc.js', content: encode('export {}') },
  { href: 'protobase.shell.json', content: encode(JSON.stringify(manifest)) },
]

const statement = (bytes: Uint8Array) => {
  const { payload, signature } = JSON.parse(new TextDecoder().decode(bytes)) as { payload: string; signature: string }
  const signed = Buffer.concat([Buffer.from(releaseStatementContext), Buffer.from(payload, 'hex')])
  return { valid: verify('sha256', signed, publicKey, Buffer.from(signature, 'hex')), binding: JSON.parse(Buffer.from(payload, 'hex').toString()) }
}

describe('shellRelease', () => {
  it('signs every file of the shell, bound to the order, the shell app id and its native packages', () => {
    const { valid, binding } = statement(shellRelease(shell({ native }), privateKey, 1_800_000_000_000))
    expect(valid).toBe(true)
    expect(binding).toMatchObject({ order: 1_800_000_000_000, appId: shellReleaseAppId, fingerprint: nativeFingerprint(native) })
    expect(binding.manifest.map((entry: { href: string }) => entry.href)).toEqual(['assets/app-abc.js', 'index.html', 'protobase.shell.json'])
  })

  it('writes the same bytes for the same shell and order', () => {
    expect(shellRelease(shell({ native }), privateKey, 1)).toEqual(shellRelease(shell({ native }), privateKey, 1))
  })

  it('refuses a shell without native packages, or with a page the host cannot name its API origin in', () => {
    expect(() => shellRelease(shell({}), privateKey, 1)).toThrow(/names no native packages/)
    expect(() => shellRelease(shell({ native: { '@capacitor/core': 8 } }), privateKey, 1)).toThrow(/names no native packages/)
    expect(() => shellRelease(shell({ native: ['@capacitor/core'] }), privateKey, 1)).toThrow(/names no native packages/)
    expect(() => shellRelease(shell({ native }).slice(0, 2), privateKey, 1)).toThrow(/holds no protobase\.shell\.json/)
    expect(() => shellRelease(shell({ native }, '<p>shell</p>'), privateKey, 1)).toThrow(/cannot be written/)
  })
})

describe('readShellFiles', () => {
  let folder = ''
  afterEach(() => rm(folder, { recursive: true, force: true }))

  it('reads every file by its path inside the folder', async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'shell-release-'))
    await mkdir(path.join(folder, 'assets'))
    await writeFile(path.join(folder, 'index.html'), '<!doctype html>')
    await writeFile(path.join(folder, 'assets', 'app-abc.js'), '1')
    const files = await readShellFiles(folder)
    expect(files.map((file) => file.href).sort()).toEqual(['assets/app-abc.js', 'index.html'])
    expect(new TextDecoder().decode(files.find((file) => file.href === 'assets/app-abc.js')!.content)).toBe('1')
  })
})

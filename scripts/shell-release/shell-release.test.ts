import { generateKeyPairSync, verify } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { releaseSignatureFile, releaseStatementContext, releaseStatementFile } from '@protobase/schema/internal'
import { nativeFingerprint } from '@protobase/server/mobile-release'
import { readShellFiles, readShellReleasePublicKey, shellRelease, shellReleaseAppId, shellSiteHeaders, verifyShellRelease } from './shell-release'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const native = { '@capacitor/core': '8.5.3', '@protobase/mobile': 'native-20' }
const encode = (text: string) => new TextEncoder().encode(text)
const shell = (manifest: object, page = '<!doctype html><html><head></head>') => [
  { href: 'index.html', content: encode(page) },
  { href: 'assets/app-abc.js', content: encode('export {}') },
  { href: 'protobase.shell.json', content: encode(JSON.stringify(manifest)) },
]

const statement = ({ bytes, signature }: ReturnType<typeof shellRelease>) => {
  const signed = Buffer.concat([Buffer.from(releaseStatementContext), bytes])
  return { valid: verify('sha256', signed, publicKey, Buffer.from(signature, 'hex')), binding: JSON.parse(bytes.toString()) }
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

describe('verifyShellRelease', () => {
  const files = shell({ native, protobase: '0.158.1' })
  const { bytes, signature } = shellRelease(files, privateKey, 1)
  const signed = [...files, { href: releaseStatementFile, content: bytes }, { href: releaseSignatureFile, content: encode(signature) }]

  it('accepts the signed shell only for its own version', () => {
    expect(verifyShellRelease(signed, publicKey, '0.158.1')).toBe(signature)
    expect(() => verifyShellRelease(signed, publicKey, '0.158.2')).toThrow(/does not name Protobase 0\.158\.2/)
  })

  it('refuses an archive signed with a key other than the pinned shell key', async () => {
    const pinnedKey = await readShellReleasePublicKey()
    expect(() => verifyShellRelease(signed, pinnedKey, '0.158.1')).toThrow(/does not verify with the pinned shell public key/)
  })

  it('refuses missing or malformed signatures and any change to the statement bytes', () => {
    expect(() => verifyShellRelease(signed.slice(0, -1), publicKey, '0.158.1')).toThrow(/holds no release\.json\.sig/)
    const malformed = [...signed.slice(0, -1), { href: releaseSignatureFile, content: encode(signature + '\n') }]
    expect(() => verifyShellRelease(malformed, publicKey, '0.158.1')).toThrow(/Invalid encoding/)
    const changed = signed.map((file) => (file.href === releaseStatementFile ? { ...file, content: bytes.subarray(0, -1) } : file))
    expect(() => verifyShellRelease(changed, publicKey, '0.158.1')).toThrow(/does not verify with the pinned shell public key/)
  })

  it('refuses altered files', () => {
    const changed = signed.map((file) => (file.href === 'index.html' ? { ...file, content: encode('changed') } : file))
    expect(() => verifyShellRelease(changed, publicKey, '0.158.1')).toThrow(/does not describe the unpacked Protobase shell/)
  })
})

describe('shellSiteHeaders', () => {
  it('sets only the release statement header and checks the static asset line limit', () => {
    const signature = 'ab'.repeat(384)
    expect(shellSiteHeaders(signature)).toBe(`/release.json\n  Protobase-Release-Signature: ${signature}\n`)
    expect(() => shellSiteHeaders('ab'.repeat(1000))).toThrow(/exceeds the static asset header line limit/)
  })
})

import { createHash, generateKeyPairSync, verify } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { releaseStatementContext } from '@protobase/schema/internal'
import { nativeFingerprint } from '@protobase/server/mobile-release'
import { writeBundleRelease } from './bundle-release'

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const page = '<!doctype html><head></head>'

describe('writeBundleRelease', () => {
  let dir = ''
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const publicDir = (index = page) => {
    dir = mkdtempSync(path.join(tmpdir(), 'protobase-bundle-release-'))
    mkdirSync(path.join(dir, 'assets'))
    writeFileSync(path.join(dir, 'index.html'), index)
    writeFileSync(path.join(dir, 'assets', 'a-1.js'), 'export {}')
    return dir
  }
  const mobile = { appId: 'com.example.shop', plugins: { '@capacitor/camera': '^8.0.0' }, push: true }
  const native = { '@capacitor/core': '8.5.3' }
  const input = (folder: string) => ({ publicDir: folder, spa: 'index.html', appId: 'com.example.shop', mobile, native, builtAt: 1_800_000_000_000, signingKey: privateKey })

  it("states every public file as built, bound to the build time, the app id and its binaries' fingerprint, signed with the app's key", async () => {
    const folder = publicDir()
    await writeBundleRelease(input(folder))
    const { payload, signature } = JSON.parse(readFileSync(path.join(folder, 'release.json'), 'utf8')) as { payload: string; signature: string }
    const bytes = Buffer.from(payload, 'hex')
    expect(verify('sha256', Buffer.concat([Buffer.from(releaseStatementContext), bytes]), publicKey, Buffer.from(signature, 'hex'))).toBe(true)
    expect(JSON.parse(bytes.toString())).toEqual({
      manifest: [
        { href: 'assets/a-1.js', checksum: sha('export {}'), sizeInBytes: 9 },
        { href: 'index.html', checksum: sha(page), sizeInBytes: page.length },
      ],
      order: 1_800_000_000_000,
      appId: 'com.example.shop',
      fingerprint: nativeFingerprint(native, mobile.plugins, { push: true }),
    })
  })

  it('stops at a page the app cannot name its API origin in', async () => {
    await expect(writeBundleRelease(input(publicDir('<head></head>')))).rejects.toThrow("The mobile app's release cannot be written: the app's index.html does not start with <!doctype html>")
  })
})

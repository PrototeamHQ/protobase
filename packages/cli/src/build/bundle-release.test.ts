import { createHash, generateKeyPairSync, verify } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { releaseStatementContext } from '@protobase/schema/internal'
import { writeBundleRelease } from './bundle-release'

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const mobile = { appId: 'com.example.shop', plugins: {} }

describe('writeBundleRelease', () => {
  let dir = ''
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const publicDir = () => {
    dir = mkdtempSync(path.join(tmpdir(), 'protobase-bundle-release-'))
    mkdirSync(path.join(dir, 'assets'))
    writeFileSync(path.join(dir, 'index.html'), '<head></head>')
    writeFileSync(path.join(dir, 'assets', 'a-1.js'), 'export {}')
    return dir
  }
  const statementIn = (folder: string) => JSON.parse(readFileSync(path.join(folder, 'release.json'), 'utf8')) as { payload: string; signature?: string }

  it('lists every public file as built, bound to the build time and the app id, unsigned without a key', async () => {
    const folder = publicDir()
    const release = await writeBundleRelease({ publicDir: folder, mobile, builtAt: 1_800_000_000_000 })
    const statement = statementIn(folder)
    expect(statement).not.toHaveProperty('signature')
    expect(JSON.parse(Buffer.from(statement.payload, 'hex').toString())).toEqual({
      manifest: [
        { href: 'assets/a-1.js', checksum: sha('export {}'), sizeInBytes: 9 },
        { href: 'index.html', checksum: sha('<head></head>'), sizeInBytes: 13 },
      ],
      order: [1_800_000_000_000, 0],
      appId: 'com.example.shop',
    })
    expect(release.id).toBe(sha(readFileSync(path.join(folder, 'release.json'), 'utf8')).slice(0, 16))
  })

  it("signs it with the app's own key, and replaces the statement an earlier build left", async () => {
    const folder = publicDir()
    writeFileSync(path.join(folder, 'release.json'), 'old')
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    await writeBundleRelease({ publicDir: folder, mobile, builtAt: 1, signingKey: privateKey })
    const { payload, signature } = statementIn(folder)
    const bytes = Buffer.from(payload, 'hex')
    expect(JSON.parse(bytes.toString()).manifest.map((file: { href: string }) => file.href)).toEqual(['assets/a-1.js', 'index.html'])
    expect(verify('sha256', Buffer.concat([Buffer.from(releaseStatementContext), bytes]), publicKey, Buffer.from(signature!, 'hex'))).toBe(true)
  })
})

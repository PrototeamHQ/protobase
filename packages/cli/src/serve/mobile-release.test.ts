import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { generateKeyPairSync } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { releaseOrder } from '@protobase/server/mobile-release'
import { releaseOrigin, servedRelease } from './mobile-release'

const { privateKey: signingKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })

describe('releaseOrigin', () => {
  it("is the issuer's https origin, or plain http to this machine only", () => {
    expect(releaseOrigin('https://shop.example.com/')).toBe('https://shop.example.com')
    expect(releaseOrigin('http://localhost:3000')).toBe('http://localhost:3000')
    expect(releaseOrigin('http://192.168.1.5:3000')).toBeUndefined()
    expect(releaseOrigin('not a url')).toBeUndefined()
    expect(releaseOrigin(undefined)).toBeUndefined()
  })
})

describe('servedRelease', () => {
  let publicDir: string
  beforeAll(async () => {
    publicDir = await mkdtemp(path.join(tmpdir(), 'protobase-release-'))
    await writeFile(path.join(publicDir, 'index.html'), '<head></head>')
  })
  afterAll(() => rm(publicDir, { recursive: true, force: true }))

  const site = () => ({ publicDir, spa: 'index.html', api: ['/api'], builtAt: 5 })
  const mobile = { appId: 'com.example.shop', plugins: { '@capacitor/camera': '^8.0.0' } }
  const issuer = 'https://shop.example.com'

  it('serves the site’s files, its page naming the API origin', async () => {
    const release = await servedRelease({ site: site(), mobile, issuer, signingKey })
    expect(new TextDecoder().decode(release?.files.get('index.html'))).toContain('content="https://shop.example.com"')
  })

  it('states the order releaseOrder computes and the app id, and nothing of a binary', async () => {
    const release = await servedRelease({ site: site(), mobile, issuer, signingKey })
    const { payload } = JSON.parse(new TextDecoder().decode(release?.statement)) as { payload: string }
    const { manifest, ...binding } = JSON.parse(Buffer.from(payload, 'hex').toString()) as Record<string, unknown>
    expect(binding).toEqual({ order: releaseOrder({ builtAt: 5 }), appId: mobile.appId })
    expect(manifest).toEqual([expect.objectContaining({ href: 'index.html' })])
  })

  it('is none without a mobile section, the site, an origin an app calls, a signing key or a build time', async () => {
    expect(await servedRelease({ site: site(), issuer, signingKey })).toBeUndefined()
    expect(await servedRelease({ mobile, issuer, signingKey })).toBeUndefined()
    expect(await servedRelease({ site: site(), mobile, issuer: 'http://shop.example.com', signingKey })).toBeUndefined()
    expect(await servedRelease({ site: site(), mobile, issuer })).toBeUndefined()
    expect(await servedRelease({ site: { publicDir, spa: 'index.html', api: ['/api'] }, mobile, issuer, signingKey })).toBeUndefined()
  })
})

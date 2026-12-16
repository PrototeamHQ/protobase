import { generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { mobileReleaseBasePath, releaseFilePath, releaseStatementFile } from '@protobase/schema/internal'
import { composeRelease } from './release'
import { mobileReleaseApp } from './release-app'

const text = (value: string) => new TextEncoder().encode(value)
const { privateKey: key } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const files = [
  { href: 'index.html', content: text('<!doctype html>') },
  { href: 'assets/app-abc.js', content: text('export {}') },
  { href: 'assets/a b?#.js', content: text('odd') },
]
const release = composeRelease(files, { key, binding: { order: [1, 0], appId: 'com.example.shop' } })
const app = mobileReleaseApp({ release })
const get = (path: string, server = app) => server.request(`${mobileReleaseBasePath}/${path}`)

describe('mobileReleaseApp', () => {
  it('serves the statement, kept briefly by a cache, whatever the query', async () => {
    const response = await get(`${releaseStatementFile}?t=1797453239000`)
    expect(response.status).toBe(200)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(release.statement)
    expect(response.headers.get('cache-control')).toBe('public, max-age=60')
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
  })

  it('serves each file at its own path, kept for good, ignoring the query', async () => {
    for (const { href, content } of files) {
      const response = await get(`${releaseFilePath(href)}?h=abc`)
      expect(response.status).toBe(200)
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(content)
      expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    }
    expect((await get('index.html')).headers.get('content-type')).toContain('text/html')
  })

  it('serves nothing else, and nothing without a release', async () => {
    expect((await get('missing.js')).status).toBe(404)
    expect((await get('..%2Fsecret')).status).toBe(404)
    expect((await get('%E0%A4%A')).status).toBe(404)
    expect((await get(releaseStatementFile, mobileReleaseApp({}))).status).toBe(404)
  })
})

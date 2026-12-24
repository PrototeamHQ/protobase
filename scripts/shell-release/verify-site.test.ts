import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { releaseSignatureFile, releaseSignatureHeader, releaseStatementFile } from '@protobase/schema/internal'
import { verifyShellSite } from './verify-site'

const releasePath = `/${releaseStatementFile}`
const release = '{"order":2}'
const signature = 'new-signature'
const index = '<!doctype html><p>New shell</p>'

const releaseResponse = (body = release, header = signature) =>
  new Response(body, { headers: { [releaseSignatureHeader]: header } })

describe('verifyShellSite', () => {
  let folder: string
  let server: Bun.Server<undefined> | undefined

  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'verify-shell-site-'))
    await Promise.all([
      writeFile(path.join(folder, releaseStatementFile), release),
      writeFile(path.join(folder, releaseSignatureFile), signature),
      writeFile(path.join(folder, 'index.html'), index),
    ])
  })

  afterEach(async () => {
    await server?.stop(true)
    server = undefined
    await rm(folder, { recursive: true, force: true })
  })

  it('waits for the release bytes, signature header and index to all match', async () => {
    let releaseRequests = 0
    let indexRequests = 0
    server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch(request) {
        switch (new URL(request.url).pathname) {
          case releasePath:
            releaseRequests++
            if (releaseRequests === 1) return releaseResponse('{"order":1}', 'old-signature')
            if (releaseRequests === 2) return releaseResponse(release, 'old-signature')
            return releaseResponse()
          case '/index.html':
            return new Response(++indexRequests < 4 ? '<p>Old shell</p>' : index)
          default:
            return new Response(null, { status: 404 })
        }
      },
    })

    await verifyShellSite(folder, server.url.href, { intervalMs: 1, timeoutMs: 2_000 })
    expect(releaseRequests).toBe(4)
    expect(indexRequests).toBe(4)
  })

  it.each([
    [
      'stale release bytes',
      () => releaseResponse('{"order":1}'),
      "The shell site's /release.json differs from the release archive.",
    ],
    [
      'a redirect',
      () => new Response(null, { status: 302, headers: { location: '/index.html' } }),
      'The shell site returned HTTP 302 for /release.json (expected 200).',
    ],
    [
      'a missing release',
      () => new Response(null, { status: 404 }),
      'The shell site returned HTTP 404 for /release.json (expected 200).',
    ],
  ] as const)('reports %s when it persists', async (_name, response, message) => {
    let releaseRequests = 0
    server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch(request) {
        if (new URL(request.url).pathname === releasePath) {
          releaseRequests++
          return response()
        }
        return new Response(index)
      },
    })

    await expect(verifyShellSite(folder, server.url.href, { intervalMs: 10, timeoutMs: 250 })).rejects.toThrow(message)
    expect(releaseRequests).toBeGreaterThan(1)
  })
})

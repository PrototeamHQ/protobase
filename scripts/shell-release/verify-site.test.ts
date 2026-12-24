import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { releaseSignatureFile, releaseSignatureHeader, releaseStatementFile } from '@protobase/schema/internal'
import { verifyShellSite } from './verify-site'

const releasePath = `/${releaseStatementFile}`
const release = '{"order":2}'
const signature = 'new-signature'
const index = '<!doctype html><p>New shell</p>'

describe('verifyShellSite', () => {
  let folder: string
  let server: Server | undefined

  const startSite = async (handler: RequestListener) => {
    server = createServer(handler)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  }

  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'verify-shell-site-'))
    await Promise.all([
      writeFile(path.join(folder, releaseStatementFile), release),
      writeFile(path.join(folder, releaseSignatureFile), signature),
      writeFile(path.join(folder, 'index.html'), index),
    ])
  })

  afterEach(async () => {
    server?.close()
    server = undefined
    await rm(folder, { recursive: true, force: true })
  })

  it('waits for the release bytes, signature header and index to all match', async () => {
    let releaseRequests = 0
    let indexRequests = 0
    const origin = await startSite((request, response) => {
      switch (request.url) {
        case releasePath:
          releaseRequests++
          response.setHeader(releaseSignatureHeader, releaseRequests < 3 ? 'old-signature' : signature)
          response.end(releaseRequests === 1 ? '{"order":1}' : release)
          break
        case '/index.html':
          response.end(++indexRequests < 4 ? '<p>Old shell</p>' : index)
          break
        default:
          response.writeHead(404).end()
      }
    })

    await verifyShellSite(folder, origin, { intervalMs: 1, timeoutMs: 2_000 })
    expect(releaseRequests).toBe(4)
    expect(indexRequests).toBe(4)
  })

  it.each([
    [
      'stale release bytes',
      200,
      '{"order":1}',
      "The shell site's /release.json differs from the release archive.",
    ],
    [
      'a redirect',
      302,
      '',
      'The shell site returned HTTP 302 for /release.json (expected 200).',
    ],
    [
      'a missing release',
      404,
      '',
      'The shell site returned HTTP 404 for /release.json (expected 200).',
    ],
  ] as const)('reports %s when it persists', async (_name, status, body, message) => {
    let releaseRequests = 0
    const origin = await startSite((request, response) => {
      if (request.url === releasePath) {
        releaseRequests++
        response.setHeader(releaseSignatureHeader, signature)
        if (status === 302) response.setHeader('location', '/index.html')
        response.writeHead(status).end(body)
        return
      }
      response.end(index)
    })

    await expect(verifyShellSite(folder, origin, { intervalMs: 10, timeoutMs: 250 })).rejects.toThrow(message)
    expect(releaseRequests).toBeGreaterThan(1)
  })
})

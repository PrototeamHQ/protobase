import { createHash, createPublicKey, generateKeyPairSync, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { releaseManifestFile, releaseStatementContext, releaseStatementFile } from '@protobase/schema/internal'
import { releaseManifest } from './release'
import { shellReleaseSite } from './shell-site'

const text = (value: string) => new TextEncoder().encode(value)
const read = (value: Uint8Array | undefined) => JSON.parse(new TextDecoder().decode(value)) as Record<string, unknown>
const { privateKey: key, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const files = [
  { href: 'index.html', content: text('<!doctype html>') },
  { href: 'protobase.shell.json', content: text('{"builtAt":1}') },
  { href: 'assets/app-abc.js', content: text('console.log(1)') },
]
const site = (appIds: string[]) => shellReleaseSite({ files, key, order: [1800000000000, 0], appIds })
const pointer = (map: Map<string, Uint8Array>, appId: string) => read(map.get(`apps/${appId}/release.json`)).bundleId as string

describe('shellReleaseSite', () => {
  it("puts each app's pointer, its release's own files under its folder and the hashed assets at their own paths", () => {
    const map = site(['net.example.app'])
    const id = pointer(map, 'net.example.app')
    expect(read(map.get('apps/net.example.app/release.json'))).toEqual({ bundleId: id, required: false })
    expect([...map.keys()].sort()).toEqual(
      [
        '404.html',
        '_headers',
        'apps/net.example.app/release.json',
        'assets/app-abc.js',
        `releases/${id}/index.html`,
        `releases/${id}/protobase.shell.json`,
        `releases/${id}/${releaseManifestFile}`,
        `releases/${id}/${releaseStatementFile}`,
      ].sort(),
    )
    expect(map.get('assets/app-abc.js')).toEqual(text('console.log(1)'))
    expect(read(map.get(`releases/${id}/${releaseManifestFile}`))).toEqual(releaseManifest(files) as unknown as Record<string, unknown>)
  })

  it('signs a statement that binds the manifest, the order and the app, and no binary or shell version', () => {
    const map = site(['net.example.app'])
    const id = pointer(map, 'net.example.app')
    const statement = map.get(`releases/${id}/${releaseStatementFile}`)!
    const { payload, signature } = read(statement) as { payload: string; signature: string }
    const bytes = Buffer.from(payload, 'hex')
    expect(verify('sha256', Buffer.concat([Buffer.from(releaseStatementContext), bytes]), publicKey, Buffer.from(signature, 'hex'))).toBe(true)
    const manifest = createHash('sha256').update(map.get(`releases/${id}/${releaseManifestFile}`)!).digest('hex')
    expect(JSON.parse(bytes.toString())).toEqual({ manifest, order: [1800000000000, 0], appId: 'net.example.app' })
    const spki = createPublicKey(key).export({ type: 'spki', format: 'der' })
    expect(id).toBe(createHash('sha256').update(statement).update(spki).digest('hex').slice(0, 16))
  })

  it('signs a release of its own for each app, which share the hashed assets', () => {
    const map = site(['net.example.app', 'net.example.other'])
    const [a, b] = [pointer(map, 'net.example.app'), pointer(map, 'net.example.other')]
    expect(a).not.toBe(b)
    expect(map.has(`releases/${a}/index.html`) && map.has(`releases/${b}/index.html`)).toBe(true)
    expect([...map.keys()].filter((path) => path.startsWith('assets/'))).toEqual(['assets/app-abc.js'])
  })

  it('caches everything but the pointers for good', () => {
    const headers = new TextDecoder().decode(site(['net.example.app']).get('_headers'))
    expect(headers).toContain('/assets/*\n  Cache-Control: public, max-age=31536000, immutable')
    expect(headers).toContain('/releases/*\n  Cache-Control: public, max-age=31536000, immutable')
    expect(headers).toContain('/apps/*\n  Cache-Control: public, max-age=60')
  })

  it('refuses no app id, or one a path would read otherwise', () => {
    expect(() => site([])).toThrow(/at least one app id/)
    for (const appId of ['../x', 'a/b', 'a..b', '.a', '']) expect(() => site([appId])).toThrow(/is no app id/)
  })
})

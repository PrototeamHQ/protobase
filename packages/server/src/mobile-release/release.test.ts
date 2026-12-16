import { createHash, generateKeyPairSync, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { releaseManifestFile, releaseStatementContext, releaseStatementFile } from '@protobase/schema/internal'
import { composeRelease, releaseId, releaseManifest, type ReleaseSigning } from './release'

const text = (value: string) => new TextEncoder().encode(value)
const sha256 = (value: Uint8Array) => createHash('sha256').update(value).digest('hex')
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const signing: ReleaseSigning = { key: privateKey, binding: { order: [1, 0], appId: 'com.example.shop' } }
const files = [
  { href: 'index.html', content: text('<!doctype html>') },
  { href: 'assets/app-abc.js', content: text('console.log(1)') },
]
const payloadOf = (statement: Uint8Array) => {
  const { payload, signature } = JSON.parse(new TextDecoder().decode(statement)) as { payload: string; signature: string }
  return { bytes: Buffer.from(payload, 'hex'), signature: Buffer.from(signature, 'hex') }
}

describe('releaseManifest', () => {
  it('lists each file by href with its sha256 in hex and its size', () => {
    expect(releaseManifest(files)).toEqual([
      { href: 'assets/app-abc.js', checksum: sha256(text('console.log(1)')), sizeInBytes: 14 },
      { href: 'index.html', checksum: sha256(text('<!doctype html>')), sizeInBytes: 15 },
    ])
  })
})

describe('composeRelease', () => {
  it('keeps every file by href, and names the release by the sha256 of its statement', () => {
    const release = composeRelease(files, signing)
    expect([...release.files.keys()].sort()).toEqual(['assets/app-abc.js', 'index.html'])
    expect(release.files.get('index.html')).toEqual(files[0]!.content)
    expect(release.id).toBe(sha256(release.statement).slice(0, 16))
    expect(releaseId(release.statement)).toBe(release.id)
  })

  it('states, signed after the context line, the manifest itself, the order and the app', () => {
    const { bytes, signature } = payloadOf(composeRelease(files, signing).statement)
    expect(verify('sha256', Buffer.concat([Buffer.from(releaseStatementContext), bytes]), publicKey, signature)).toBe(true)
    expect(verify('sha256', bytes, publicKey, signature)).toBe(false)
    expect(JSON.parse(bytes.toString())).toEqual({ manifest: releaseManifest(files), order: [1, 0], appId: 'com.example.shop' })
  })

  it('states it unsigned, with no signature at all, for an app without a key of its own', () => {
    const statement = JSON.parse(new TextDecoder().decode(composeRelease(files, { binding: { order: [1, 0], appId: 'com.example.shop' } }).statement))
    expect(Object.keys(statement)).toEqual(['payload'])
    expect(JSON.parse(Buffer.from(statement.payload, 'hex').toString())).toEqual({ manifest: releaseManifest(files), order: [1, 0], appId: 'com.example.shop' })
  })

  it('names no app when the binding names none, as the shell release for every host app does', () => {
    const { bytes } = payloadOf(composeRelease(files, { key: privateKey, binding: { order: [1, 0] } }).statement)
    expect(Object.keys(JSON.parse(bytes.toString()))).toEqual(['manifest', 'order'])
  })

  it('gives the same files in any order one id, and another for other files, order or app', () => {
    const id = (binding: ReleaseSigning['binding'], of = files) => composeRelease(of, { key: privateKey, binding }).id
    expect(id(signing.binding, [...files].reverse())).toBe(id(signing.binding))
    const changed = [files[0]!, { href: 'assets/app-abc.js', content: text('console.log(2)') }]
    const ids = new Set([id(signing.binding), id(signing.binding, changed), id({ order: [2, 0], appId: 'com.example.shop' }), id({ order: [1, 0], appId: 'com.example.other' }), id({ order: [1, 0] })])
    expect(ids.size).toBe(5)
  })

  it("refuses an app file with the statement's or the manifest's name", () => {
    expect(() => composeRelease([{ href: releaseStatementFile, content: text('{}') }], signing)).toThrow(/rename it/)
    expect(() => composeRelease([{ href: releaseManifestFile, content: text('[]') }], signing)).toThrow(/rename it/)
  })
})

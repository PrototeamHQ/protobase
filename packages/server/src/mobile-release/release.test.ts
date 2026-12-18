import { createHash, generateKeyPairSync, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { releaseStatementContext, releaseStatementFile } from '@protobase/schema/internal'
import { composeRelease, releaseManifest, type ReleaseSigning } from './release'

const text = (value: string) => new TextEncoder().encode(value)
const sha256 = (value: Uint8Array) => createHash('sha256').update(value).digest('hex')
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const signing: ReleaseSigning = { key: privateKey, order: 1_800_000_000_000, appId: 'com.example.shop', fingerprint: '0123456789abcdef' }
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
  it('states, signed after the context line, the manifest itself, the order, the app and the fingerprint', () => {
    const { bytes, signature } = payloadOf(composeRelease(files, signing))
    expect(verify('sha256', Buffer.concat([Buffer.from(releaseStatementContext), bytes]), publicKey, signature)).toBe(true)
    expect(verify('sha256', bytes, publicKey, signature)).toBe(false)
    expect(JSON.parse(bytes.toString())).toEqual({ manifest: releaseManifest(files), order: 1_800_000_000_000, appId: 'com.example.shop', fingerprint: '0123456789abcdef' })
  })

  it('states the same files in any order alike, and other files, order, app or fingerprint otherwise', () => {
    const payload = (of: typeof files, changes: Partial<ReleaseSigning> = {}) => payloadOf(composeRelease(of, { ...signing, ...changes })).bytes.toString()
    expect(payload([...files].reverse())).toBe(payload(files))
    const changed = [files[0]!, { href: 'assets/app-abc.js', content: text('console.log(2)') }]
    expect(new Set([payload(files), payload(changed), payload(files, { order: 2 }), payload(files, { appId: 'com.example.other' }), payload(files, { fingerprint: 'fedcba9876543210' })]).size).toBe(5)
  })

  it("refuses an app file with the statement's name", () => {
    expect(() => composeRelease([{ href: releaseStatementFile, content: text('{}') }], signing)).toThrow(/rename it/)
  })
})

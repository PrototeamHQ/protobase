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

  it("refuses an app file with the statement's name in any case, or two files whose names differ only in case", () => {
    expect(() => composeRelease([{ href: releaseStatementFile, content: text('{}') }], signing)).toThrow(/of release\.json, but for case/)
    expect(() => composeRelease([{ href: 'Release.JSON', content: text('{}') }], signing)).toThrow(/of release\.json, but for case/)
    expect(() => composeRelease([...files, { href: 'Index.html', content: text('<p>') }], signing)).toThrow(/Index\.html has the name of another file/)
  })

  it('refuses a release the app would refuse: too many files, a file or files too large, or a path too long', () => {
    const many = Array.from({ length: 10_001 }, (_, index) => ({ href: `assets/${index}.js`, content: text('') }))
    expect(() => composeRelease(many, signing)).toThrow(/10001 files, and the app takes at most 10000/)
    expect(() => composeRelease([{ href: 'big.bin', content: new Uint8Array(64 * 1024 * 1024 + 1) }], signing)).toThrow(/big\.bin is larger than 64 MiB/)
    const quarter = Array.from({ length: 5 }, (_, index) => ({ href: `part${index}.bin`, content: new Uint8Array(60 * 1024 * 1024) }))
    expect(() => composeRelease(quarter, signing)).toThrow(/larger than 256 MiB together/)
    expect(() => composeRelease([{ href: `${'a/'.repeat(512)}x`, content: text('') }], signing)).toThrow(/longer than 1024 bytes/)
    expect(() => composeRelease([{ href: `${'a/'.repeat(511)}x`, content: text('') }], signing)).not.toThrow()
  })
})

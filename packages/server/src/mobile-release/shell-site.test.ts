import { generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { releaseStatementFile } from '@protobase/schema/internal'
import { composeRelease } from './release'
import { shellReleaseSite } from './shell-site'

const text = (value: string) => new TextEncoder().encode(value)
const { privateKey: key } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const order = [1800000000000, 0]
const files = [
  { href: 'index.html', content: text('<!doctype html>') },
  { href: 'protobase.shell.json', content: text('{"builtAt":1}') },
  { href: 'assets/app-abc.js', content: text('console.log(1)') },
]

describe('shellReleaseSite', () => {
  it('puts the statement at release.json and each file at its own path, flat, as an app\'s own origin serves its build\'s', () => {
    const site = shellReleaseSite({ files, key, order })
    expect([...site.keys()].sort()).toEqual(['404.html', '_headers', 'assets/app-abc.js', 'index.html', 'protobase.shell.json', releaseStatementFile])
    expect(site.get('index.html')).toEqual(files[0]!.content)
    expect(site.get('404.html')).toEqual(new Uint8Array())
  })

  it('signs one release for every app, bound to its order alone', () => {
    const statement = shellReleaseSite({ files, key, order }).get(releaseStatementFile)!
    expect(statement).toEqual(composeRelease(files, { key, binding: { order } }).statement)
    const { payload } = JSON.parse(new TextDecoder().decode(statement)) as { payload: string }
    expect(Object.keys(JSON.parse(Buffer.from(payload, 'hex').toString()))).toEqual(['manifest', 'order'])
  })

  it('keeps every file for good but the statement, which a cache keeps briefly', () => {
    const headers = new TextDecoder().decode(shellReleaseSite({ files, key, order }).get('_headers'))
    expect(headers).toContain('/*\n  Cache-Control: public, max-age=31536000, immutable')
    expect(headers).toContain(`/${releaseStatementFile}\n  ! Cache-Control\n  Cache-Control: public, max-age=60`)
  })

  it("refuses a shell file the site's host reads", () => {
    expect(() => shellReleaseSite({ files: [...files, { href: '_headers', content: text('') }], key, order })).toThrow(/_headers/)
  })
})

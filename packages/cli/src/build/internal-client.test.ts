import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { internalClientFile, internalClientId, internalClientPlugin } from './internal-client'

let dir = ''
afterEach(() => rmSync(dir, { recursive: true, force: true }))

type Hook = (id: string) => string | undefined
const resolve = (plugin: ReturnType<typeof internalClientPlugin>, id: string) => (plugin.resolveId as Hook)(id)
const load = (plugin: ReturnType<typeof internalClientPlugin>, id: string) => (plugin.load as Hook)(id)

describe('internalClientFile', () => {
  it('takes a module that exists, by its absolute path', () => {
    dir = mkdtempSync(path.join(tmpdir(), 'protobase-internal-client-'))
    const file = path.join(dir, 'client.tsx')
    writeFileSync(file, 'export default {}\n')
    expect(internalClientFile(file)).toBe(file)
  })

  it('refuses a relative path, which would resolve inside whatever folder the build runs in', () => {
    expect(() => internalClientFile('./client.tsx')).toThrow('--internal-client takes an absolute path, not ./client.tsx')
  })

  it('stops the build on a module that does not exist', () => {
    expect(() => internalClientFile('/nowhere/client.tsx')).toThrow('--internal-client names /nowhere/client.tsx, which does not exist')
  })
})

describe('internalClientPlugin', () => {
  it('resolves the shell\'s import to the named module', () => {
    expect(resolve(internalClientPlugin('/platform/client.tsx'), internalClientId)).toBe('/platform/client.tsx')
  })

  it('resolves it to an empty module without one, and leaves every other import alone', () => {
    const plugin = internalClientPlugin()
    const id = resolve(plugin, internalClientId)!
    expect(load(plugin, id)).toBe('export default {}\n')
    expect(resolve(plugin, 'react')).toBeUndefined()
  })
})

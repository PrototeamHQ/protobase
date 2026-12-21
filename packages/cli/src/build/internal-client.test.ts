import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { internalClientEntry, internalClientId, internalClientPlugin, internalClientVariable } from './internal-client'

let dir = ''
afterEach(() => rmSync(dir, { recursive: true, force: true }))

type Hook = (id: string) => string | undefined
const resolve = (plugin: ReturnType<typeof internalClientPlugin>, id: string) => (plugin.resolveId as Hook)(id)
const load = (plugin: ReturnType<typeof internalClientPlugin>, id: string) => (plugin.load as Hook)(id)

describe('internalClientEntry', () => {
  it('names no module when the environment names none', () => {
    expect(internalClientEntry({})).toBeUndefined()
    expect(internalClientEntry({ [internalClientVariable]: '' })).toBeUndefined()
  })

  it('gives the module the environment names, by its absolute path', () => {
    dir = mkdtempSync(path.join(tmpdir(), 'protobase-internal-client-'))
    const file = path.join(dir, 'client.tsx')
    writeFileSync(file, 'export default {}\n')
    expect(internalClientEntry({ [internalClientVariable]: path.relative(process.cwd(), file) })).toBe(file)
  })

  it('stops the build on a module that does not exist', () => {
    expect(() => internalClientEntry({ [internalClientVariable]: '/nowhere/client.tsx' })).toThrow(`${internalClientVariable} names /nowhere/client.tsx, which does not exist`)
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

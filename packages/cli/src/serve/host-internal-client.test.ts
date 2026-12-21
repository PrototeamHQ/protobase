import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hostInternalClient, internalClientVariable, withInternalClient } from './host-internal-client'

describe("the hosting platform's client code for an app", () => {
  let dir: string
  let module: string
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-internal-client-'))
    module = path.join(dir, 'client.js')
    await writeFile(module, 'export default {}')
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it("is read from the server's own environment, served at a path named by its content", () => {
    expect(hostInternalClient({}, { cwd: dir })).toBeUndefined()
    const read = hostInternalClient({ [internalClientVariable]: module }, { cwd: dir })
    expect(read?.body).toBe('export default {}')
    expect(read?.path).toMatch(/^\/-\/internal-client\.[0-9a-f]{12}\.js$/)
  })

  it('stops the server when an env file sets it, Bun\'s or the one serve loaded, as an app\'s files never choose it', async () => {
    await writeFile(path.join(dir, '.env.production'), `${internalClientVariable}=${module}\n`)
    expect(() => hostInternalClient({ [internalClientVariable]: module }, { cwd: dir })).toThrow(`${internalClientVariable} is set in ${path.join(dir, '.env.production')}; only the server's own environment may set it`)
    expect(() => hostInternalClient({}, { cwd: dir })).toThrow('only the server\'s own environment may set it')
    const other = await mkdtemp(path.join(tmpdir(), 'protobase-internal-client-env-'))
    await writeFile(path.join(other, '.env'), `${internalClientVariable}=${module}\n`)
    const elsewhere = await mkdtemp(path.join(tmpdir(), 'protobase-internal-client-cwd-'))
    expect(() => hostInternalClient({ [internalClientVariable]: module }, { cwd: elsewhere, envFile: path.join(other, '.env') })).toThrow(`is set in ${path.join(other, '.env')}`)
    await Promise.all([rm(other, { recursive: true, force: true }), rm(elsewhere, { recursive: true, force: true })])
  })

  it('takes an absolute path of a file only', () => {
    expect(() => hostInternalClient({ [internalClientVariable]: 'client.js' }, { cwd: dir })).toThrow(`${internalClientVariable} takes an absolute path, not client.js`)
    expect(() => hostInternalClient({ [internalClientVariable]: dir }, { cwd: dir })).toThrow(`${internalClientVariable} names ${dir}, which is no file`)
  })

  it("is named in the shell's page head", () => {
    expect(withInternalClient('<head><title>x</title></head>', { path: '/-/internal-client.0123456789ab.js', body: '' })).toBe('<head><title>x</title><meta name="protobase-internal-client" content="/-/internal-client.0123456789ab.js"></head>')
  })
})

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppError } from '../app-error'
import { appFilesUnder, errorOrigin, throwingFile } from './error-origin'

// What `run` throws.
const thrown = (run: () => unknown) => {
  try {
    run()
  } catch (error) {
    return error
  }
  throw new Error('it did not throw')
}

describe('throwingFile', () => {
  it('is the first frame in a file, past the frames of the runtime', () => {
    expect(throwingFile('Error: x\n    at JSON.parse (<anonymous>)\n    at parse (/srv/app/config.js:3:9)\n    at /srv/opt/serve.js:1:1')).toBe('/srv/app/config.js')
    expect(throwingFile('Error: x\n    at native\n    at file:///srv/app/config.js:3:9')).toBe('/srv/app/config.js')
    expect(throwingFile('Error: x\n    at Socket.emit (node:events:518:28)\n    at node:net:1:1\n    at async /srv/opt/serve.js:10:2')).toBe('/srv/opt/serve.js')
    expect(throwingFile('Error: x\n    at processTicksAndRejections (native:7:39)')).toBeUndefined()
  })
})

describe('errorOrigin', () => {
  let dir = ''
  let app: Record<string, () => never>
  let dependency: Record<string, () => never>
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-error-origin-'))
    await writeFile(path.join(dir, 'app.mjs'), "export const fail = () => { throw new Error('the app broke') }\nexport const address = () => { const url = new URL('nope'); return url }\n")
    await mkdir(path.join(dir, 'node_modules/dependency'), { recursive: true })
    await writeFile(path.join(dir, 'node_modules/dependency/index.mjs'), "export const fail = () => { throw new Error('the dependency broke') }\n")
    app = await import(pathToFileURL(path.join(dir, 'app.mjs')).href)
    dependency = await import(pathToFileURL(path.join(dir, 'node_modules/dependency/index.mjs')).href)
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it("is the app's for an error thrown in its code, a runtime function it called included", () => {
    expect(errorOrigin(thrown(app.fail!), appFilesUnder(dir))).toBe('app')
    expect(errorOrigin(thrown(app.address!), appFilesUnder(dir))).toBe('app')
  })

  it("is the framework's for an error thrown in Protobase's code or in a package of the app's node_modules", () => {
    expect(errorOrigin(thrown(() => JSON.parse('{')), appFilesUnder(dir))).toBe('framework')
    expect(errorOrigin(new Error('Protobase broke'), appFilesUnder(dir))).toBe('framework')
    expect(errorOrigin(thrown(dependency.fail!), appFilesUnder(dir))).toBe('framework')
  })

  it("is the app's for an AppError, which Protobase's code throws for what the app must fix", () => {
    expect(errorOrigin(new AppError('auth.organizations takes { enabled: true }'), appFilesUnder(dir))).toBe('app')
  })

  it("is the framework's for a value that is no error, or an error without a frame in a file", () => {
    expect(errorOrigin('the app broke', appFilesUnder(dir))).toBe('framework')
    expect(errorOrigin(Object.assign(new Error('x'), { stack: 'Error: x' }), appFilesUnder(dir))).toBe('framework')
  })
})

describe('appFilesUnder', () => {
  it('takes the files under any of its folders, outside node_modules', () => {
    const isAppFile = appFilesUnder('/srv/app', '/data/app')
    expect(isAppFile('/srv/app/protobase.config.js')).toBe(true)
    expect(isAppFile('/data/app/chunks/jobs.js')).toBe(true)
    expect(isAppFile('/srv/app/node_modules/sharp/lib/index.js')).toBe(false)
    expect(isAppFile('/srv/application/protobase.config.js')).toBe(false)
    expect(isAppFile('/srv/opt/protobase-serve.js')).toBe(false)
  })
})

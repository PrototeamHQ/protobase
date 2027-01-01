import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import * as modules from '../../packages/modules/index'
import { stampManifest, stampModule } from './module-version.mjs'

const dir = path.resolve(import.meta.dirname, '../../packages/modules')
const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'))

describe('the version of the official modules', () => {
  it('is the package’s, and the package publishes the metadata of every module it exports', () => {
    // A group, such as financials(), returns modules and has no metadata of its own.
    expect(manifest.protobaseModule).toEqual(Object.values(modules).flatMap((module) => ('manifest' in module ? [module.manifest] : [])))
    for (const module of manifest.protobaseModule) expect(module.version).toBe(manifest.version)
  })

  it('is stamped into the package, its metadata and each module', () => {
    const stamped = stampManifest(manifest, '1.2.3')
    expect(stamped).toEqual({ ...manifest, version: '1.2.3', protobaseModule: manifest.protobaseModule.map((module: object) => ({ ...module, version: '1.2.3' })) })
    for (const { id } of manifest.protobaseModule) {
      const source = readFileSync(path.join(dir, 'modules', id, 'module.ts'), 'utf8')
      expect(stampModule(source, manifest.version, '1.2.3')).toContain("version: '1.2.3'")
    }
  })

  it('leaves a package without modules as it is, but for its version', () => {
    expect(stampManifest({ name: 'plain', version: '0.1.0' }, '1.2.3')).toEqual({ name: 'plain', version: '1.2.3' })
  })

  it('refuses a module that does not name the package’s version once', () => {
    expect(() => stampModule("version: '0.1.0'", '0.2.0', '1.2.3')).toThrow('found it 0 times')
    expect(() => stampModule("version: '0.1.0', version: '0.1.0'", '0.1.0', '1.2.3')).toThrow('found it 2 times')
  })
})

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { registerFile, typesFile, writeProjectTypes } from './project-types'

describe('writeProjectTypes with locales/', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-types-'))
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'app', dependencies: { '@protobase/layout': '1.0.0', '@protobase/ui': '1.0.0' } }))
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  const touch = async (file: string) => {
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true })
    await writeFile(path.join(dir, file), '{}')
  }

  it("registers each namespace by its English file, and lets TypeScript read JSON", async () => {
    await Promise.all(['config/index.ts', 'locales/en/invoices.json', 'locales/en/translation.json', 'locales/nl/invoices.json', 'locales/nl/translation.json'].map(touch))
    await writeProjectTypes(dir)
    const register = await readFile(path.join(dir, registerFile), 'utf8')
    expect(register).toContain("import type * as app from '../config/index'")
    expect(register).not.toContain('export {}')
    expect(register).toContain('    locales: {\n      "invoices": typeof import("../locales/en/invoices.json")\n      "translation": typeof import("../locales/en/translation.json")\n    }')
    expect(JSON.parse(await readFile(path.join(dir, typesFile), 'utf8'))).toMatchObject({ compilerOptions: { resolveJsonModule: true }, include: ['../**/*', 'register.d.ts'] })
  })

  it('registers the namespaces of locales/ without a config/index.ts, and neither without both', async () => {
    await touch('locales/nl/invoices.json')
    await writeProjectTypes(dir)
    const register = await readFile(path.join(dir, registerFile), 'utf8')
    expect(register).not.toContain('config/index')
    // Kept a module by `export {}`, so its `declare module` augments @protobase/layout rather than replacing it
    expect(register).toMatch(/^export \{\}$/m)
    expect(register).toContain('"invoices": typeof import("../locales/nl/invoices.json")')
    await rm(path.join(dir, 'locales'), { recursive: true })
    await rm(path.join(dir, registerFile))
    await writeProjectTypes(dir)
    expect(JSON.parse(await readFile(path.join(dir, typesFile), 'utf8'))).toEqual({ compilerOptions: {} })
  })
  it("intersects an app's locale entry with its module's entry of the same namespace", async () => {
    await Promise.all(['locales/en/translation.json', 'modules/notes/locales/en/translation.json'].map(touch))
    await writeProjectTypes(dir, [{
      manifest: { package: 'fixtures', id: 'notes', export: 'notes', options: {}, version: '1.0.0', protobase: '*' },
      entry: pathToFileURL(path.join(dir, 'modules/notes/module.ts')).href,
      options: {},
    }])
    const register = await readFile(path.join(dir, registerFile), 'utf8')
    expect(register).toContain('"translation": typeof import("../modules/notes/locales/en/translation.json") & typeof import("../locales/en/translation.json")')
  })

})

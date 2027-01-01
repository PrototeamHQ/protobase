import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { conventionModules, sourceFiles } from './project-files'

describe('conventionModules', () => {
  let dir = ''
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('carries the assistant and MCP tool files a project has', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-conventions-'))
    for (const file of ['assistant/tools.ts', 'mcp/tools.ts', 'mcp/notes.md']) {
      await mkdir(path.dirname(path.join(dir, file)), { recursive: true })
      await writeFile(path.join(dir, file), 'export default []\n')
    }
    expect(conventionModules(dir)).toEqual(['assistant/tools.ts', 'mcp/tools.ts'])
  })
})

describe('sourceFiles', () => {
  let dir = ''
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('reads locales/ as the texts without config/index.ts', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-source-files-'))
    await mkdir(path.join(dir, 'locales/en'), { recursive: true })
    await writeFile(path.join(dir, 'locales/en/invoices.json'), '')
    const send = { send: { title: 'Send' } }
    const files = sourceFiles(dir, async (paths) => paths.map(() => send))
    expect(await files.resources?.()).toEqual({ 'locales/': { kind: 'locales', languages: { en: { invoices: send } } } })
  })

  it('loads the resources once, however often they are asked for', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-source-files-'))
    await mkdir(path.join(dir, 'config'))
    await writeFile(path.join(dir, 'config/index.ts'), '')
    const loads: string[][] = []
    const files = sourceFiles(dir, async (paths) => {
      loads.push(paths)
      return [{}]
    })
    expect(await files.resources?.()).toBe(await files.resources?.())
    expect(loads).toEqual([[path.join(dir, 'config/index.ts')]])
  })

  it('has no resources without config/index.ts or locales/', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-source-files-'))
    expect(sourceFiles(dir, async () => []).resources).toBeUndefined()
  })
})

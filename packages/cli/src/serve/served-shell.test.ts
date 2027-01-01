import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ownShellDir, servedShell } from './served-shell'

describe('servedShell', () => {
  let dir: string
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-own-shell-'))
    await writeFile(path.join(dir, 'protobase.shell.json'), JSON.stringify({ protobase: '0.12.5', paths: ['/index.html', '/assets'], builtAt: 1_700_000_000_000, native: {} }))
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it("serves the server's own shell when it has one, else the bundle's copy", async () => {
    expect(await servedShell(dir)).toEqual({ shell: { dir, paths: ['/index.html', '/assets'] }, note: `the app of Protobase 0.12.5 from ${dir}` })
    expect(await servedShell(undefined)).toEqual({ note: "the bundle's copy of the app" })
  })

  it("refuses a release that is none, naming its file, and takes one that names its files", async () => {
    const file = path.join(dir, 'release.json')
    for (const [text, says] of [['{', 'its manifest is in no JSON'], ['null', 'it names no manifest'], ['{}', 'it names no manifest']] as const) {
      await writeFile(file, text)
      await expect(servedShell(dir)).rejects.toThrow(`${file} is no release: ${says}`)
    }
    await writeFile(file, '{"manifest":[{"href":"index.html"}]}')
    expect((await servedShell(dir)).shell?.release).toEqual(['/release.json', '/release.json.sig', '/index.html'])
    await rm(file)
  })

  it('refuses a folder that holds no shell', async () => {
    await expect(servedShell(tmpdir())).rejects.toThrow(`${tmpdir()} holds no shell: it has no protobase.shell.json`)
  })
})

describe('ownShellDir', () => {
  it('is PROTOBASE_SHELL, else the installed shell, else none', () => {
    expect(ownShellDir({ PROTOBASE_SHELL: 'shell' }, '/installed')).toBe(path.resolve('shell'))
    expect(ownShellDir({}, '/installed')).toBe('/installed')
    expect(ownShellDir({}, undefined)).toBeUndefined()
  })
})

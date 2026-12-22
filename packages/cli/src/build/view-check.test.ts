import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { extensionTrees } from './view-check'

describe("an extension's trees", () => {
  const dirs: string[] = []
  afterEach(async () => {
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
  })
  const folder = async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'protobase-extension-'))
    dirs.push(dir)
    return dir
  }

  it("are read with nothing written in its folder, which may be read-only", async () => {
    const [platform, project] = [await folder(), await folder()]
    await mkdir(path.join(platform, 'config'))
    await writeFile(path.join(platform, 'config/index.ts'), "export const today = { name: 'today' }\n")
    await extensionTrees(platform, project)
    expect(await readdir(platform)).toEqual(['config'])
  })

  it('are none without a config/index.ts', async () => {
    expect(await extensionTrees(await folder(), await folder())).toEqual({})
  })
})

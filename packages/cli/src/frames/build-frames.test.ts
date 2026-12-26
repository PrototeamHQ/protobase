import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { frame } from '@protobase/layout'
import { buildFrames } from './build-frames'
import { findAllFrames, findFrames } from './find-frames'

let projectDir: string

beforeEach(async () => {
  projectDir = await mkdtemp(path.join(tmpdir(), 'protobase-frames-'))
  await mkdir(path.join(projectDir, 'config/spend/map'), { recursive: true })
  await writeFile(path.join(projectDir, 'config/spend/page.ts'), `import { frame } from '@protobase/layout'\nexport const SpendMap = frame('SpendMap', { bundle: './map/main.ts' })\n`)
  await writeFile(path.join(projectDir, 'config/spend/map/main.ts'), `import './map.css'\ndocument.body.textContent = 'spend'\n`)
  await writeFile(path.join(projectDir, 'config/spend/map/map.css'), `body { color: red }\n`)
})

afterEach(async () => {
  await rm(projectDir, { recursive: true, force: true })
})

const SpendMap = frame('SpendMap', { bundle: './map/main.ts' })

describe('buildFrames', () => {
  it('builds each frame the config draws into one page named by its hash', async () => {
    const publicDir = path.join(projectDir, 'dist/public')
    const built = await buildFrames({ projectDir, publicDir, used: { pages: [{ tree: SpendMap({}) }] }, ignore: [path.join(projectDir, 'dist')] })
    const { file, sha256 } = built.SpendMap!
    const page = await readFile(path.join(publicDir, file), 'utf8')
    expect(file).toBe(`frames/SpendMap.${sha256.slice(0, 12)}.html`)
    expect(createHash('sha256').update(page).digest('hex')).toBe(sha256)
    expect(page).toContain('<script type="module">document.body.textContent=`spend`;</script>')
    expect(page).toContain('<style>body{color:red}')
  }, 30_000)

  it("builds a frame an extension's folder declares and its config draws", async () => {
    const extension = path.join(projectDir, 'platform')
    await mkdir(path.join(extension, 'config/badge'), { recursive: true })
    await writeFile(path.join(extension, 'config/badge/page.ts'), `import { frame } from '@protobase/layout'\nexport const Badge = frame('Badge', { bundle: './main.ts' })\n`)
    await writeFile(path.join(extension, 'config/badge/main.ts'), `document.body.textContent = 'badge'\n`)
    const Badge = frame('Badge', { bundle: './main.ts' })
    const built = await buildFrames({ projectDir, publicDir: path.join(projectDir, 'dist/public'), used: { extended: [{ pages: [{ tree: Badge({}) }] }] }, ignore: [path.join(projectDir, 'dist'), extension], extensions: [extension] })
    expect(Object.keys(built)).toEqual(['Badge'])
  }, 30_000)

  it('builds nothing for a config that draws no frame', async () => {
    expect(await buildFrames({ projectDir, publicDir: path.join(projectDir, 'dist/public'), used: { pages: [] } })).toEqual({})
  })

  it('refuses a frame the config draws that no source file declares', async () => {
    const Other = frame('Other', { bundle: './other.ts' })
    await expect(buildFrames({ projectDir, publicDir: path.join(projectDir, 'dist/public'), used: { pages: [{ tree: Other({}) }] } })).rejects.toThrow('The config draws frame "Other", which no source file of the project declares')
  })
})

describe('findFrames', () => {
  it('refuses two frames of one name with different bundles', async () => {
    await writeFile(path.join(projectDir, 'config/spend/other.ts'), `import { frame } from '@protobase/layout'\nexport const SpendMap = frame('SpendMap', { bundle: './other/main.ts' })\n`)
    await expect(findFrames(projectDir)).rejects.toThrow('frame "SpendMap" is declared in')
  })

  it("reads none out of an earlier build's output, wherever it lies, and those beside it", async () => {
    const extension = path.join(projectDir, 'platform')
    await mkdir(path.join(extension, 'dist'), { recursive: true })
    await writeFile(path.join(extension, 'page.ts'), `import { frame } from '@protobase/layout'\nexport const Badge = frame('Badge', { bundle: './badge.ts' })\n`)
    await writeFile(path.join(extension, 'dist/protobase.bundle.json'), '{}')
    await writeFile(path.join(extension, 'dist/protobase.config.js'), `import { frame } from '@protobase/layout'\nexport const Badge = frame('Badge', { bundle: './badge.ts' })\n`)
    expect([...(await findAllFrames(projectDir, [extension])).keys()].sort()).toEqual(['Badge', 'SpendMap'])
  })

  it('skips node_modules, hidden folders and the folders it is told to', async () => {
    await mkdir(path.join(projectDir, 'node_modules/x'), { recursive: true })
    await writeFile(path.join(projectDir, 'node_modules/x/index.ts'), `import { frame } from '@protobase/layout'\nexport const X = frame('X', { bundle: './x.ts' })\n`)
    expect([...(await findFrames(projectDir)).keys()]).toEqual(['SpendMap'])
    expect([...(await findFrames(projectDir, [path.join(projectDir, 'config')])).keys()]).toEqual([])
  })

  it.each(['modules/retained', 'modules/@example/tools/retained'])('discovers selected module frames and ignores %s in the app scan', async (folder) => {
    const selected = path.join(projectDir, 'node_modules/selected')
    const inactive = path.join(projectDir, folder)
    const shared = path.join(projectDir, 'modules/shared')
    await Promise.all([selected, inactive, shared].map((dir) => mkdir(dir, { recursive: true })))
    await Promise.all([
      writeFile(path.join(inactive, 'module.ts'), `import { frame } from '@protobase/layout'
export const Badge = frame('Badge', { bundle: './stale.ts' })
export const Inactive = frame('Inactive', { bundle: './inactive.ts' })`),
      writeFile(path.join(selected, 'module.ts'), `import { frame } from '@protobase/layout'
export const Badge = frame('Badge', { bundle: './selected.ts' })`),
      writeFile(path.join(shared, 'frame.ts'), `import { frame } from '@protobase/layout'
export const Shared = frame('Shared', { bundle: './shared.ts' })`),
    ])
    const frames = await findAllFrames(projectDir, [selected], [selected])
    expect([...frames.keys()].sort()).toEqual(['Badge', 'Shared', 'SpendMap'])
    expect(frames.get('Badge')?.file).toBe(path.join(selected, 'module.ts'))
    const local = await findAllFrames(projectDir, [inactive], [inactive])
    expect([...local.keys()].sort()).toEqual(['Badge', 'Inactive', 'Shared', 'SpendMap'])
    expect(local.get('Badge')?.file).toBe(path.join(inactive, 'module.ts'))
  })
})

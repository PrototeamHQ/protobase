import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { f, resource } from '@protobase/schema'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadSharp, sharpLookup } from './load-sharp'

const photos = (field: 'variants' | 'placeholder' | 'plain') => {
  const photo = f.file().accept(['image/*'])
  const fields = {
    variants: photo.variants({ thumb: { width: 96, format: 'webp' } }),
    placeholder: photo.placeholder('photo_placeholder'),
    plain: photo,
  }
  return resource('photos').table('photos').fields({ id: f.integer(), photo: fields[field], photo_placeholder: f.text().readOnly().optional() }).primaryKey((r) => r.id).toModel()
}

describe('loadSharp', () => {
  let dir: string
  // A module in a folder of its own, whose node_modules hold a sharp that runs `code`.
  const moduleBeside = async (name: string, code?: string) => {
    const folder = path.join(dir, name)
    await mkdir(path.join(folder, 'node_modules/sharp'), { recursive: true })
    if (code) await writeFile(path.join(folder, 'node_modules/sharp/index.js'), code)
    return path.join(folder, 'package.json')
  }

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-sharp-'))
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it('loads the installed sharp for a field with variants or a placeholder', () => {
    expect(loadSharp([photos('variants')])).toBeTypeOf('function')
    expect(loadSharp([photos('placeholder')])).toBeTypeOf('function')
  })

  it("takes the app's before the server's", async () => {
    const lookup = [await moduleBeside('app', "module.exports = 'app'"), await moduleBeside('server', "module.exports = 'server'")]
    expect(loadSharp([photos('variants')], lookup)).toBe('app')
    expect(loadSharp([photos('variants')], [await moduleBeside('empty'), lookup[1]!])).toBe('server')
  })

  it('looks no further than the first one it finds', async () => {
    const refused = 'not/an/absolute/path'
    expect(() => loadSharp([photos('variants')], [refused])).toThrow()
    expect(loadSharp([photos('variants')], [await moduleBeside('first', "module.exports = 'first'"), refused])).toBe('first')
  })

  it("looks in the app's folder first, wherever the server was started", async () => {
    const root = path.dirname(await moduleBeside('bundle', "module.exports = 'bundle'"))
    expect(loadSharp([photos('variants')], sharpLookup(root))).toBe('bundle')
  })

  it('looks for none without such a field', () => {
    expect(loadSharp([photos('plain')], [])).toBeUndefined()
  })

  it('names the fields and how to install sharp when it is missing', async () => {
    const lookup = [await moduleBeside('empty')]
    expect(() => loadSharp([photos('variants')], lookup)).toThrow('photos.photo make image variants or placeholders, which need sharp, and it is not installed: run `bun add sharp` in the app, or install it where the server runs')
  })

  it("passes on sharp's own error when it is installed and cannot load", async () => {
    const lookup = [await moduleBeside('broken', "throw new Error('Could not load the sharp module using the linux-x64 runtime')")]
    expect(() => loadSharp([photos('variants')], lookup)).toThrow('Could not load the sharp module using the linux-x64 runtime')
  })
})

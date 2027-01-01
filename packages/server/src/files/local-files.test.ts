import { chmod, mkdir, readdir, readFile, readlink, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HttpProblem } from '../problem'
import { localFileStore } from './local-files'
import { providerFromUrl } from './providers'
import { tempDir } from './testing/temp-dir'

const streamOf = (text: string) => new Blob([text]).stream()
const textOf = async (stream: ReadableStream<Uint8Array> | undefined) => new Response(stream).text()

let folder: Awaited<ReturnType<typeof tempDir>>
beforeEach(async () => {
  folder = await tempDir()
})
afterEach(() => folder.remove())

describe('the local file store', () => {
  it('writes, reads whole and in ranges, lists and deletes', async () => {
    const store = localFileStore(folder.dir)
    expect(await store.put('acme/a.txt', streamOf('hello world'))).toEqual({ size: 11 })
    await store.put('acme/b.txt', streamOf('b'))
    expect(await textOf(await store.read('acme/a.txt'))).toBe('hello world')
    expect(await textOf(await store.read('acme/a.txt', { start: 6, end: 10 }))).toBe('world')
    expect(await store.head('acme/a.txt')).toMatchObject({ path: 'acme/a.txt', size: 11 })
    expect((await store.list('acme/')).map((object) => object.path)).toEqual(['acme/a.txt', 'acme/b.txt'])
    await store.delete('acme/a.txt')
    await store.delete('acme/a.txt')
    expect(await store.head('acme/a.txt')).toBeUndefined()
    expect(await store.read('acme/a.txt')).toBeUndefined()
    expect(await store.list('nothing/')).toEqual([])
    expect((await store.list('')).map((object) => object.path)).toEqual(['acme/b.txt'])
  })

  it('leaves nothing behind when a write fails half way', async () => {
    const store = localFileStore(folder.dir)
    const failing = new ReadableStream<Uint8Array>({
      start: (controller) => {
        controller.enqueue(new TextEncoder().encode('part'))
        controller.error(new Error('the client went away'))
      },
    })
    await expect(store.put('acme/c.txt', failing)).rejects.toThrow('the client went away')
    expect(await store.head('acme/c.txt')).toBeUndefined()
    expect(await readdir(path.join(folder.dir, '.tmp'))).toEqual([])
  })

  it('never reaches outside its folder', async () => {
    const store = localFileStore(folder.dir)
    await expect(store.put('../escape.txt', streamOf('x'))).rejects.toThrow('outside the file store')
    await expect(store.read('/etc/passwd')).rejects.toThrow('outside the file store')
  })

  it('never reaches outside its folder through a symlink in it', async () => {
    const outside = path.join(folder.dir, 'outside')
    const inside = path.join(folder.dir, 'store')
    await mkdir(outside)
    await mkdir(inside)
    await writeFile(path.join(outside, 'secret.txt'), 'secret')
    await symlink(outside, path.join(inside, 'folder'))
    await symlink(path.join(outside, 'secret.txt'), path.join(inside, 'file.txt'))
    const store = localFileStore(inside)
    await expect(store.read('folder/secret.txt')).rejects.toThrow('outside the file store')
    await expect(store.read('file.txt')).rejects.toThrow('outside the file store')
    await expect(store.put('folder/new/a.txt', streamOf('x'))).rejects.toThrow('outside the file store')
    await expect(store.delete('folder/secret.txt')).rejects.toThrow('outside the file store')
    expect(await store.list('')).toEqual([])
    expect(await readdir(outside)).toEqual(['secret.txt'])
    expect(await readFile(path.join(outside, 'secret.txt'), 'utf8')).toBe('secret')
  })

  it('neither replaces nor deletes an entry outside its folder that leads back into it', async () => {
    const outside = path.join(folder.dir, 'outside')
    const inside = path.join(folder.dir, 'store')
    await mkdir(outside)
    await mkdir(inside)
    await writeFile(path.join(inside, 'a.txt'), 'kept')
    await symlink(outside, path.join(inside, 'folder'))
    await symlink(path.join(inside, 'a.txt'), path.join(outside, 'back.txt'))
    const store = localFileStore(inside)
    await expect(store.put('folder/back.txt', streamOf('x'))).rejects.toThrow('outside the file store')
    await expect(store.delete('folder/back.txt')).rejects.toThrow('outside the file store')
    expect(await readlink(path.join(outside, 'back.txt'))).toBe(path.join(inside, 'a.txt'))
    expect(await readFile(path.join(inside, 'a.txt'), 'utf8')).toBe('kept')
  })

  it('deletes and replaces a symlink inside it, not the file it leads to', async () => {
    const store = localFileStore(folder.dir)
    await store.put('a.txt', streamOf('kept'))
    for (const name of ['one.txt', 'two.txt']) await symlink(path.join(folder.dir, 'a.txt'), path.join(folder.dir, name))
    expect(await textOf(await store.read('one.txt'))).toBe('kept')
    await store.delete('one.txt')
    await store.put('two.txt', streamOf('new'))
    expect((await store.list('')).map((object) => object.path)).toEqual(['a.txt', 'two.txt'])
    expect(await textOf(await store.read('a.txt'))).toBe('kept')
    expect(await textOf(await store.read('two.txt'))).toBe('new')
  })

  it('lists without reading the folders its symlinks lead to', async () => {
    const outside = path.join(folder.dir, 'outside')
    const inside = path.join(folder.dir, 'store')
    await mkdir(outside)
    await symlink(outside, path.join(outside, 'loop'))
    const store = localFileStore(inside)
    await store.put('acme/a.txt', streamOf('a'))
    await symlink(outside, path.join(inside, 'acme', 'linked'))
    await symlink(path.join(inside, 'acme'), path.join(inside, 'again'))
    await chmod(outside, 0o000)
    const listed = await store.list('').finally(() => chmod(outside, 0o755))
    expect(listed.map((object) => object.path)).toEqual(['acme/a.txt'])
  })

  it('lists the whole store for an empty prefix alone', async () => {
    const store = localFileStore(folder.dir)
    await store.put('acme/a.txt', streamOf('a'))
    expect(await store.list('')).toHaveLength(1)
    await expect(store.list('/')).rejects.toThrow('outside the file store')
  })

  it('lists paths from its root, however the prefix is written', async () => {
    const store = localFileStore(folder.dir)
    await store.put('acme/a.txt', streamOf('a'))
    for (const prefix of ['acme', 'acme/', './acme', 'acme/../acme/', path.join(folder.dir, 'acme')]) {
      expect((await store.list(prefix)).map((object) => object.path)).toEqual(['acme/a.txt'])
    }
  })

  it('leaves out symlinks that lead nowhere', async () => {
    const store = localFileStore(folder.dir)
    await store.put('a.txt', streamOf('a'))
    for (const [name, target] of [['self', 'self'], ['gone', 'missing.txt'], ['through', 'a.txt/b']] as const) await symlink(path.join(folder.dir, target), path.join(folder.dir, name))
    expect((await store.list('')).map((object) => object.path)).toEqual(['a.txt'])
  })

  it('may itself be a symlink to the folder', async () => {
    await mkdir(path.join(folder.dir, 'disk'))
    await symlink(path.join(folder.dir, 'disk'), path.join(folder.dir, 'store'))
    const store = localFileStore(path.join(folder.dir, 'store'))
    await store.put('acme/a.txt', streamOf('hello'))
    expect(await textOf(await store.read('acme/a.txt'))).toBe('hello')
    expect((await store.list('')).map((object) => object.path)).toEqual(['acme/a.txt'])
  })

  it('refuse a file past the limits its URL sets with 507, leaving nothing behind', async () => {
    const { store } = providerFromUrl(`file://${folder.dir}?max_files=2&max_bytes=10`, 'X')
    await store.put('acme/a.txt', streamOf('hello'))
    const refused = await store.put('acme/b.txt', streamOf('world wide')).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(HttpProblem)
    expect((refused as HttpProblem).status).toBe(507)
    expect(await store.head('acme/b.txt')).toBeUndefined()
    expect(await readdir(path.join(folder.dir, '.tmp'))).toEqual([])
    await store.put('acme/b.txt', streamOf('world'))
    await expect(store.put('acme/c.txt', streamOf(''))).rejects.toThrow('The file storage is full')
  })
})

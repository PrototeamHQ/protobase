import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readShell } from './shell-files'

const folders: string[] = []
const shell = async (files: Record<string, string>) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'shell-'))
  folders.push(folder)
  for (const [href, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(folder, href)), { recursive: true })
    await writeFile(path.join(folder, href), text)
  }
  return folder
}
afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true })
})

describe('readShell', () => {
  it('reads every file by its path inside the folder, and orders the release by its build time', async () => {
    const folder = await shell({ 'index.html': '<!doctype html>', 'protobase.shell.json': '{"builtAt":1800000000000}', 'assets/app-abc.js': '1' })
    const { files, order } = await readShell(folder)
    expect(files.map((file) => file.href).sort()).toEqual(['assets/app-abc.js', 'index.html', 'protobase.shell.json'])
    expect(new TextDecoder().decode(files.find((file) => file.href === 'assets/app-abc.js')!.content)).toBe('1')
    expect(order).toEqual([1800000000000, 0])
  })

  it('refuses a folder without the shell manifest, or one that names no build time', async () => {
    await expect(readShell(await shell({ 'index.html': '' }))).rejects.toThrow(/holds no protobase\.shell\.json/)
    await expect(readShell(await shell({ 'protobase.shell.json': '{}' }))).rejects.toThrow(/names no build time/)
  })
})

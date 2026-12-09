import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appFilesIn } from './app-files'

describe('appFilesIn', () => {
  let dir = ''
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-app-files-'))
    await mkdir(path.join(dir, 'dist'))
    await writeFile(path.join(dir, 'dist/protobase.config.js'), '')
    await writeFile(path.join(dir, 'dist/protobase-serve.js'), '')
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it("counts the bundle folder's files as the app's, but not those of its node_modules", () => {
    const isAppFile = appFilesIn(path.join(dir, 'dist/protobase.config.js'))
    expect(isAppFile(path.join(dir, 'dist/protobase.config.js'))).toBe(true)
    expect(isAppFile(path.join(dir, 'dist/chunks/bikes.js'))).toBe(true)
    expect(isAppFile(path.join(dir, 'dist/node_modules/sharp/lib/index.js'))).toBe(false)
    expect(isAppFile(path.join(dir, 'other.js'))).toBe(false)
  })

  it('does not count the running serve runtime as the app, when it sits in the bundle folder, by either of its paths', async () => {
    await symlink(path.join(dir, 'dist'), path.join(dir, 'current'))
    const isAppFile = appFilesIn(path.join(dir, 'current/protobase.config.js'), path.join(dir, 'current/protobase-serve.js'))
    expect(isAppFile(path.join(dir, 'current/protobase-serve.js'))).toBe(false)
    expect(isAppFile(path.join(dir, 'dist/protobase-serve.js'))).toBe(false)
    expect(isAppFile(path.join(dir, 'dist/protobase.config.js'))).toBe(true)
  })

  it('takes a serve runtime with no file on disk, as a compiled executable runs from its embedded file', () => {
    const isAppFile = appFilesIn(path.join(dir, 'dist/protobase.config.js'), '/$bunfs/root/protobase-serve')
    expect(isAppFile('/$bunfs/root/protobase-serve')).toBe(false)
    expect(isAppFile(path.join(dir, 'dist/protobase.config.js'))).toBe(true)
  })

  it('counts the folder of a linked config module as the app too', async () => {
    await mkdir(path.join(dir, 'link'))
    await symlink(path.join(dir, 'dist/protobase.config.js'), path.join(dir, 'link/protobase.config.js'))
    const isAppFile = appFilesIn(path.join(dir, 'link/protobase.config.js'))
    expect(isAppFile(path.join(dir, 'link/protobase.config.js'))).toBe(true)
    expect(isAppFile(path.join(dir, 'dist/protobase.config.js'))).toBe(true)
  })
})

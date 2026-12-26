import { mkdir, mkdtemp, readdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { withModuleCopy } from './copy-source'

it('refuses to create an ejected copy through a module folder outside the app', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-module-copy-'))
  const app = path.join(dir, 'app')
  const source = path.join(dir, 'source')
  const other = path.join(dir, 'other')
  try {
    await Promise.all([app, source, other].map((folder) => mkdir(folder)))
    await symlink(other, path.join(app, 'modules'), 'dir')
    await expect(withModuleCopy(app, source, path.join(app, 'modules/fixtures/notes'), false, async () => {}))
      .rejects.toThrow('points outside the app')
    expect(await readdir(other)).toEqual([])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

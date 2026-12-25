import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { addModules } from './edit-config'

it('reports every requested package that is missing before editing a config', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-module-edit-'))
  try {
    await expect(addModules(dir, ['@example/fixture-notes/notes', '@example/fixture-lists/lists']))
      .rejects.toThrow(
        'Cannot add modules:\n'
        + '  Install @example/fixture-notes with your package manager, then run protobase module add @example/fixture-notes/notes\n'
        + '  Install @example/fixture-lists with your package manager, then run protobase module add @example/fixture-lists/lists',
      )
    expect(await readdir(dir)).toEqual([])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

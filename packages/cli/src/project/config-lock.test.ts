import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { withProjectConfigLock } from './config-lock'

it('holds the config lock in the checkout’s ignored local state folder', async () => {
  const project = await mkdtemp(path.join(tmpdir(), 'protobase-project-lock-'))
  const folder = path.join(project, '.protobase')
  const lock = path.join(folder, 'config.lock')
  try {
    await withProjectConfigLock(project, async () => {
      expect(await readFile(path.join(folder, '.gitignore'), 'utf8')).toBe('*\n')
      expect(await readdir(lock)).toEqual([expect.stringMatching(/\.ticket$/)])
    })
    expect(await readdir(lock)).toEqual([])
  } finally {
    await rm(project, { recursive: true, force: true })
  }
})

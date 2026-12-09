import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { buildBundlePlugins } from './bundle-plugins'

let projectDir = ''
afterEach(() => rm(projectDir, { recursive: true, force: true }))

it('builds no plugin for a project without protobase.ui.tsx whose files carry no classes, nor extensions with UI', async () => {
  projectDir = await mkdtemp(path.join(tmpdir(), 'protobase-bundle-plugins-'))
  expect(await buildBundlePlugins({ projectDir, publicDir: path.join(projectDir, 'public'), extensions: [], ignore: [], sourceMaps: false })).toEqual([])
})

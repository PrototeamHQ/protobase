import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { version } from '../package.json'
import { appPackage } from './app-package'
import { generateApp } from './generate'

it('names every non-registry resolution before writing any app files', async () => {
  const packagesDir = await mkdtemp(path.join(tmpdir(), 'protobase-packages-'))
  try {
    const dependencies = {
      relative: 'file:./module.tgz', absolute: 'file:/tmp/module.tgz', linked: 'link:../linked',
      remote: 'https://example.com/archive.tgz', source: 'git+https://example.com/source.git',
    }
    const packages = Object.fromEntries(Object.entries(dependencies).map(([name, value]) => [name, [`${name}@${value}`, {}]]))
    await writeFile(path.join(packagesDir, 'bun.lock'), JSON.stringify({
      workspaces: { '': { dependencies, devDependencies: appPackage(version).devDependencies } },
      packages: { '@protobase/cli': [`@protobase/cli@${version}`], ...packages, 'outer/inner': ['inner@file:../inner', {}] },
    }))
    await expect(generateApp({ name: 'app', modules: [], packagesDir, targetDir: path.join(packagesDir, 'dest') }))
      .rejects.toThrow('Non-registry dependencies: relative, absolute, linked, remote, source, outer/inner. Publish them or install published versions before generating an app.')
    expect(await readdir(packagesDir)).toEqual(['bun.lock'])
  } finally {
    await rm(packagesDir, { recursive: true, force: true })
  }
})

import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Rolldown } from 'tsdown'

const bundledDirs = new Set<string>()

/** Remembers the packages whose declarations the bundler puts in, for their licences. */
export const bundledFrom: Rolldown.Plugin = {
  name: 'bundled-from',
  generateBundle(_options, bundle) {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== 'chunk') continue
      for (const [id, { renderedLength }] of Object.entries(chunk.modules)) {
        const dir = /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+/.exec(id)?.[0]
        if (dir && renderedLength > 0) bundledDirs.add(dir)
      }
    }
  },
}

const licenseOf = async (dir: string) => {
  const { name, version, license } = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8')) as { name: string; version: string; license?: string }
  const file = (await readdir(dir)).find((entry) => /^licen[cs]e(\.|$)/i.test(entry))
  const text = file ? (await readFile(path.join(dir, file), 'utf8')).trim() : `License: ${license}`
  return `${name} ${version}\n\n${text}`
}

/** Writes the licences of the bundled packages and of those copied from `copiedDirs`. */
export const writeLicenses = async (dist: string, copiedDirs: string[]) => {
  const licenses = await Promise.all([...new Set([...bundledDirs, ...copiedDirs])].map(licenseOf))
  await writeFile(path.join(dist, 'THIRD-PARTY-LICENSES.txt'), `The declarations in this folder include those of the packages below.\n\n${licenses.sort().join('\n\n---\n\n')}\n`)
}

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { bundled } from './modules'

const packagesDir = path.join(import.meta.dirname, '../..')

// A @protobase module's source is the one its package exports it from, in this repository; another package's is the
// file of its name in src/, which exports all of it.
const sourceOf = (id: string, name: string) => {
  const [, dir, sub] = /^@protobase\/([^/]+)(\/.+)?$/.exec(id) ?? []
  if (!dir) return path.join(import.meta.dirname, '../src', `${name}.ts`)
  const { exports } = JSON.parse(readFileSync(path.join(packagesDir, dir, 'package.json'), 'utf8')) as { exports: Record<string, string> }
  const source = exports[`.${sub ?? ''}`]
  if (!source) throw new Error(`${id} is no export of packages/${dir}, so remove it from the paths of packages/types/tsconfig.json`)
  return path.join(packagesDir, dir, source)
}

/** The bundler's entries: each bundled module's source by its file's name in dist/. */
export const entries = Object.fromEntries(bundled.map(({ id, file }) => {
  const name = path.basename(file, '.d.ts')
  return [name, sourceOf(id, name)]
}))

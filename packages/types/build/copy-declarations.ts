import { existsSync, realpathSync } from 'node:fs'
import { cp, mkdir, readdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'

// Declarations a bundler cannot rewrite: globals (Node's and React's) and `export =`. They are copied as published,
// without the folders for TypeScript versions before 5.7. Each entry names its package, the one that installs it when
// this package does not, and the files an import of it reads. The package.json over them comes too: it says whether they
// are CommonJS, whose `export =` an app imports as the default (`import postgres from 'postgres'`).
const copies = [
  { to: 'global/node', from: '@types/node', files: /\.d\.ts$/ },
  { to: 'copied/undici-types', from: 'undici-types', by: '@types/node', files: /\.d\.ts$/ },
  { to: 'copied/react', from: '@types/react', files: /^(index|global|jsx-runtime|jsx-dev-runtime)\.d\.ts$/ },
  { to: 'copied/csstype', from: 'csstype', by: '@types/react', files: /^index\.d\.ts$/ },
  { to: 'copied/pg', from: '@types/pg', files: /\.d\.m?ts$/ },
  { to: 'copied/pg-types', from: 'pg-types', by: '@types/pg', files: /^index\.d\.ts$/ },
  { to: 'copied/pg-protocol', from: 'pg-protocol', by: '@types/pg', files: /^dist\/(?!.*\.test\.).*\.d\.ts$/ },
  { to: 'copied/postgres', from: 'postgres', files: /^types\/index\.d\.ts$/ },
  { to: 'copied/prismjs', from: '@types/prismjs', files: /^index\.d\.ts$/ },
]

const require = createRequire(import.meta.url)

// Looked up as a folder, since a package's exports may hide its package.json.
const packageDir = (name: string, from = require): string => {
  for (const modules of from.resolve.paths(name)!) {
    const dir = path.join(modules, name)
    if (existsSync(path.join(dir, 'package.json'))) return realpathSync(dir)
  }
  throw new Error(`${name} is not installed`)
}

const olderTypeScript = /^ts\d/

const isManifestOver = (files: string[]) => (name: string) =>
  path.basename(name) === 'package.json' && files.some((file) => path.dirname(name) === '.' || file.startsWith(`${path.dirname(name)}/`))

/** Copies the declarations into `dist` and answers the folders of the packages they are from. */
export const copyDeclarations = async (dist: string) => {
  const dirs = []
  for (const { to, from, by, files } of copies) {
    const dir = packageDir(from, by ? createRequire(path.join(packageDir(by), 'package.json')) : require)
    const names = (await readdir(dir, { recursive: true })).filter((name) => !name.includes('node_modules'))
    const declarations = names.filter((name) => files.test(name) && !olderTypeScript.test(name))
    if (declarations.length === 0) throw new Error(`${from} has none of the declarations packages/types copies`)
    for (const name of [...declarations, ...names.filter(isManifestOver(declarations))]) {
      const target = path.join(dist, to, name)
      await mkdir(path.dirname(target), { recursive: true })
      await cp(path.join(dir, name), target)
    }
    dirs.push(dir)
  }
  return dirs
}

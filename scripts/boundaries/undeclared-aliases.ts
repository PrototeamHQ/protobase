import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

type Manifest = { name: string; imports?: Record<string, string>; dependencies?: Record<string, string> }

const packageOf = (id: string) => id.split('/').slice(0, id.startsWith('@') ? 2 : 1).join('/')

/** The aliases in a package's `imports` that name a package its `dependencies` do not list, each as a line that says so. */
export const undeclaredAliases = (packagesDir: string) =>
  readdirSync(packagesDir).flatMap((dir) => {
    const file = path.join(packagesDir, dir, 'package.json')
    if (!existsSync(file)) return []
    const { name, imports = {}, dependencies = {} } = JSON.parse(readFileSync(file, 'utf8')) as Manifest
    return Object.entries(imports)
      .filter(([, target]) => !target.startsWith('./') && !Object.hasOwn(dependencies, packageOf(target)))
      .map(([alias, target]) => `${name}: ${alias} names ${target}, which its dependencies do not list`)
  })

import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { cliTypePaths } from './project-types'

type BunRuntime = {
  plugin(plugin: { name: string; setup(build: { module(id: string, load: () => { exports: Record<string, unknown>; loader: 'object' }): void }): void }): void
  resolveSync(id: string, from: string): string
}

// The CLI's own package folder, from src/project in this repository and from dist/project when installed.
const cliDir = fileURLToPath(new URL('../..', import.meta.url))
const cliRequire = createRequire(import.meta.url)

/** Every entry point of the @protobase packages the CLI carries, such as `@protobase/server/pdf`. */
export const cliProtobaseIds = () => Object.keys(cliTypePaths()).filter((id) => id.startsWith('@protobase/'))

/**
 * Under Bun, makes every later import of an entry point of the @protobase packages load the CLI's own copy, whatever
 * the importer installed (Bun's virtual modules). Each loads when it is first imported, so the CLI loads nothing it did
 * not already load or the project does not import. It loads synchronously: the development image compiles these packages
 * to CommonJS, where they `require` each other, and Bun cannot `require` a virtual module with an async loader. Bun
 * only: under Node the project's files load through Vite's module runner, which resolves them from the CLI itself. Each
 * build calls it again, which Bun takes: a plugin of the same name registered again replaces nothing it needs and
 * throws nothing.
 */
export const provideCliModules = (ids = cliProtobaseIds()) => {
  const bun = (globalThis as unknown as { Bun?: BunRuntime }).Bun
  if (!bun) throw new Error('provideCliModules runs under Bun only')
  bun.plugin({
    name: 'protobase-cli-modules',
    setup: (build) => {
      for (const id of ids) build.module(id, () => ({ exports: cliRequire(bun.resolveSync(id, cliDir)), loader: 'object' }))
    },
  })
}

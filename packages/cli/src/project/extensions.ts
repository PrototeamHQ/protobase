import { existsSync, realpathSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'
import { adminAppDir } from './admin-app'
import { protobaseFolder } from './protobase-folder'

// An extension's folder (`--extend <dir>`) and the config it holds, a protobase.config.ts.
export type Extension = { dir: string; config?: string }

export const extensionConfigFile = 'protobase.config.ts'

export const resolveExtensions = (dirs: string[]): Extension[] =>
  dirs.map((given) => {
    const resolved = path.resolve(given)
    if (!existsSync(resolved)) throw new Error(`--extend ${given}: there is no folder ${resolved}`)
    // Bundlers name modules by their real path, which is how an extension's own imports are told apart.
    const dir = realpathSync(resolved)
    const config = path.join(dir, extensionConfigFile)
    const extension = { dir, ...(existsSync(config) && { config }) }
    if (!extension.config) throw new Error(`--extend ${given}: ${dir} has no ${extensionConfigFile}`)
    return extension
  })

// The packages an extension shares with the app, so it runs on the app's own versions of them.
const shared = /^(@protobase\/[^/]+|react|react-dom)(\/.*)?$/

const inside = (file: string, dir: string) => file === dir || file.startsWith(`${dir}${path.sep}`)

// An extension's imports of @protobase/*, react and react-dom resolve from the project, as if one of its files had
// written them; the rest resolve from the extension's own folder.
export const extensionImports = (projectDir: string, extensions: Extension[]): Plugin => ({
  name: 'protobase-extension-imports',
  enforce: 'pre',
  async resolveId(id, importer, options) {
    if (!importer || !shared.test(id)) return undefined
    const from = importer.replace(/^\0/, '').replace(/\?.*$/, '')
    if (!extensions.some((extension) => inside(from, extension.dir))) return undefined
    return this.resolve(id, path.join(projectDir, extensionConfigFile), { ...options, skipSelf: true })
  },
})

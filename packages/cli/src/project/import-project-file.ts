import path from 'node:path'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import type { InlineConfig, Plugin } from 'vite'
import { serverPackage, type ServerPackage } from '../dev/server-package'
import { packageName } from '../build/packages/package-dir'
import { runtimeConditions } from './runtime-conditions'
import { typesFile, writeProjectTypes } from './project-types'

// Imports project files through Vite's module runner, which transforms the project's files and imports its packages
// as they are. Node needs it for the project's extensionless imports; it costs about a second, so Bun skips it in a
// locked project. A bundled project's imports of the packages the serve runtime supplies resolve to the CLI's own
// copies, as in `protobase dev`, whatever the project installed. Vite's transform fails on a tsconfig.json that extends a
// missing file, so the project's .protobase/tsconfig.json is written first: a project no `protobase dev` has run in yet
// has none.
const runnerImport = async (file: string, projectDir: string, resolution: ServerPackage, plugins: Plugin[] = [], readOnly = false) => {
  if (!readOnly && !existsSync(path.join(projectDir, typesFile))) await writeProjectTypes(projectDir)
  const vite = await import('vite')
  const packages: InlineConfig = resolution.from === 'cli' ? { root: resolution.root, resolve: { dedupe: resolution.dedupe } } : {}
  // The transform accepts an explicit tsconfig override. A missing generated tsconfig must not force a write.
  const oxc = readOnly && !existsSync(path.join(projectDir, typesFile)) ? { tsconfig: false } as InlineConfig['oxc'] : undefined
  const environments = { inline: { resolve: { externalConditions: runtimeConditions(vite.defaultExternalConditions) } } }
  const { module } = await vite.runnerImport<Record<string, unknown>>(file, { configFile: false, logLevel: 'error', plugins, environments, ...packages, ...(oxc && { oxc }) })
  return module
}

// A package's own file, which Node loads as it is.
const inPackage = (file: string) => file.split(path.sep).includes('node_modules')

// Bun loads a locked project's files itself, which resolve its packages from its node_modules.
const bunLoads = (projectDir: string) => process.versions.bun !== undefined && serverPackage(projectDir).from === 'project'

/**
 * Imports one of the files of the project in `projectDir`, TypeScript: Bun loads it itself, Node through Vite's module
 * runner, or a package's file as it is. A bundled project's file always goes through the runner. `resolution` says whose
 * packages the runner resolves, by default as `serverPackage` says. `protobase dev` loads this module through Vite,
 * which leaves these imports of a path as they are.
 */
export const importProjectFile = async (file: string, projectDir: string, resolution = serverPackage(projectDir)): Promise<Record<string, unknown>> =>
  inPackage(file) ? import(/* @vite-ignore */ pathToFileURL(file).href) : bunLoads(projectDir) ? import(/* @vite-ignore */ file) : runnerImport(file, projectDir, resolution)

/**
 * Imports several of the project's files in order, so that the modules they share are loaded once. Bun's module cache
 * does that itself; Vite's runner gets them as the imports of one module, which need not exist, beside the first file.
 * `fresh` reads them as they are now, in a runner of their own, also under Bun, whose cache keeps a file as it first
 * loaded it.
 */
export const importProjectFiles = async (files: string[], projectDir: string, resolution = serverPackage(projectDir), { fresh = false, readOnly = false, configText }: { fresh?: boolean; readOnly?: boolean; configText?: string } = {}): Promise<Array<Record<string, unknown>>> => {
  if (configText === undefined && !fresh && (bunLoads(projectDir) || (!readOnly && files.length === 1))) {
    const modules = []
    for (const file of files) modules.push(await importProjectFile(file, projectDir, resolution))
    return modules
  }
  const id = path.join(path.dirname(files[0]!), 'protobase-project-files.js')
  const code = [...files.map((file, i) => `import * as m${i} from ${JSON.stringify(file)}`), `export const modules = [${files.map((_, i) => `m${i}`).join(', ')}]`].join('\n')
  const virtualConfig = configText !== undefined ? files[0] : undefined
  const loaded = await runnerImport(id, projectDir, resolution, [
    {
      name: 'protobase-project-files',
      enforce: 'pre',
      resolveId(source, importer) {
        if (source === id) return `\0${id}`
        if (source === virtualConfig) return source
        if (virtualConfig && importer === virtualConfig && !existsSync(virtualConfig) && packageName(source)) {
          // Resolve from the app even when the config has no file yet. Vite still applies its dedupe list.
          return this.resolve(source, `${path.dirname(virtualConfig)}/.`, { skipSelf: true })
        }
      },
      load: (source) => source === `\0${id}` ? code : source === virtualConfig ? configText : undefined,
    },
  ], readOnly)
  return loaded.modules as Array<Record<string, unknown>>
}

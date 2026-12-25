import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AppModule } from '@protobase/config'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { findPackageDirSync } from '../build/packages/package-dir'
import { moduleEntry, moduleKey } from './manifest'

export const moduleFolder = (module: AppModule) => {
  const file = fileURLToPath(module.entry)
  if (path.basename(file) !== moduleEntry) throw new Error(`Module "${module.manifest.id}" must define its constructor in ${moduleEntry}: found ${file}`)
  return path.dirname(file)
}

export const installedModule = (projectDir: string, module: AppModule): string | undefined => {
  const { manifest } = module
  const root = findPackageDirSync(manifest.package, projectDir)
  if (!root) return
  const folder = realpathSync(moduleFolder(module))
  const nested = path.join(root, 'modules', manifest.id)
  if (folder !== root && (!existsSync(nested) || folder !== realpathSync(nested))) return
  const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version
  if (manifest.version !== version) throw new Error(`Module ${moduleKey(manifest)} says it is ${manifest.version}; its package is ${version}. Regenerate the module manifest before publishing.`)
  return root
}

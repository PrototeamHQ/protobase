import { createHash } from 'node:crypto'
import type { AppModule } from '@protobase/config'
import { moduleKey } from './manifest'

/** One module SQL file as a bundle needs it to check the options it serves with. */
export type ModuleSql = { file: string; source: string; hash: string }

export const renderModuleSql = (module: AppModule, file: string, source: string) =>
  (module.migration?.(file, source) ?? source).replaceAll('\r\n', '\n')

export const moduleSqlHash = (text: string) => createHash('sha256').update(text).digest('hex')

/** Refuse serving a module with options that would have written different migrations at build time. */
export const checkBundledModuleSql = (module: AppModule, steps: readonly ModuleSql[]) => {
  for (const { file, source, hash } of steps) {
    if (moduleSqlHash(renderModuleSql(module, file, source)) !== hash) {
      throw new Error(`Module ${moduleKey(module.manifest)} renders different SQL for step ${file} with these options. Use the build's SQL options or record new migrations and build again.`)
    }
  }
}

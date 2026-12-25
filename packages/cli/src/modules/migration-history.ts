import { moduleMigrationPrefix, recordId, textBeforeRecord } from '../migration/record/record-block'
import { readMigrationFiles } from '../migration/snapshot/migration-files'
import { moduleSqlHash } from './module-sql'

export type ModuleOrigin = { module: string; version: string; step: string; hash: string }
export type ModuleVersion = { version: string; installation?: string }

export const originLine = /^-- protobase:module (.+)$/m
const forgetLine = /^-- protobase:forget-module (.+)$/gm

export const forgetMarker = (keys: readonly string[]) => keys.map((key) => `-- protobase:forget-module ${key}`).join('\n')

export const unfinishedForget = (file: string, key: string) =>
  `The migration ${file} for ${key} was not finished. Save any statements you wrote, delete that file and its .after.sql companion if present, then run the command again.`

export const stepId = (module: string, step: string, installation?: string) =>
  `${moduleMigrationPrefix}${encodeURIComponent(module)}/${installation ? `${installation}/` : ''}${step}`

/** Module installations and forgets in numbered file order. A drop starts a new installation for its module. */
export const moduleHistory = async (dir: string) => {
  const versions = new Map<string, ModuleVersion>()
  const records = new Map<string, ModuleOrigin & { file: string }>()
  const forgotten = new Map<string, { id: string; file: string }>()
  for (const { text: recorded, file } of await readMigrationFiles(dir)) {
    const normalized = recorded.replaceAll('\r\n', '\n')
    const text = textBeforeRecord(normalized)
    const id = recordId(normalized)
    for (const [, key] of text.matchAll(forgetLine)) {
      if (!id) throw new Error(`${file} forgets module ${key} but has no migration record`)
      forgotten.set(key!, { id, file })
      versions.delete(key!)
    }
    const match = originLine.exec(text)
    if (!match && !id?.startsWith(moduleMigrationPrefix)) continue
    const origin = JSON.parse(match?.[1] ?? '{}') as ModuleOrigin
    const installation = forgotten.get(origin.module)?.id
    if (!match || typeof origin.module !== 'string' || typeof origin.step !== 'string'
      || id !== stepId(origin.module, origin.step, installation) || origin.hash !== moduleSqlHash(text.slice(match.index + match[0].length + 1, -1))) {
      throw new Error(`${file} has a changed module migration; restore the recorded file and put further changes in a new migration`)
    }
    const previous = records.get(id)
    if (previous) throw new Error(`Module migration ${origin.module}/${origin.step} was recorded twice in ${previous.file} and ${file}; keep ${previous.file} and remove the unapplied duplicate ${file}`)
    records.set(id, { ...origin, file })
    versions.set(origin.module, { version: origin.version, ...(installation && { installation }) })
  }
  return { versions, records, forgotten }
}

import path from 'node:path'
import { lockFile } from '../db/lock-file'
import { ensureProtobaseFolder } from './protobase-folder'

/** Serialize module config edits and migration generation for the same app. */
export const withProjectConfigLock = async <T>(dir: string, run: () => Promise<T>) => {
  const folder = await ensureProtobaseFolder(dir)
  const unlock = lockFile(path.join(folder, 'config.lock'), 15_000,
    `Another command is editing the config or recording migrations for ${dir}. Wait for it to finish.`)
  try {
    return await run()
  } finally {
    unlock()
  }
}

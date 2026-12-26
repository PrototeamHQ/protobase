import { createHash } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { lockFile } from '../db/lock-file'

/** Serialize module config edits and migration generation for the same app. */
export const withProjectConfigLock = async <T>(dir: string, run: () => Promise<T>) => {
  const project = await realpath(dir)
  const key = createHash('sha256').update(project).digest('hex')
  const unlock = lockFile(path.join(tmpdir(), `protobase-project-config-${key}`), 15_000,
    `Another command is editing the config or recording migrations for ${project}. Wait for it to finish.`, { shared: true })
  try {
    return await run()
  } finally {
    unlock()
  }
}

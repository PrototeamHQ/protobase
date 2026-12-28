import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { loadSourceConfig } from './source-config'

it('evaluates the edited app config and loads extension config from disk', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'protobase-source-config-'))
  try {
    const extension = path.join(dir, 'shared')
    const config = path.join(extension, 'protobase.config.ts')
    await mkdir(extension)
    await writeFile(config, "export default { name: 'Shared app' }")
    await writeFile(path.join(dir, 'protobase.config.ts'), 'export default { userTables: true }')
    const loaded = await loadSourceConfig(dir, {
      command: 'tool', extensions: [{ dir: extension, config }], readOnly: true,
      configText: 'export default { userTables: false }',
    })
    expect(loaded.userTables).toBe(false)
    expect(loaded.name).toBe('Shared app')
    await expect(loadSourceConfig(dir, {
      command: 'tool', extensions: [{ dir: extension, config }], readOnly: true,
      configText: 'export default { userTables: "false" }',
    })).rejects.toThrow('Invalid config settings:\n  protobase.config.ts · userTables: Expected true or false.')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

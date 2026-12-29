import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

it('reads and validates a config without loading the serving stack', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'protobase-preflight-'))
  try {
    writeFileSync(path.join(dir, 'protobase.config.json'), '{}')
    // A fresh process has no modules left over from other tests.
    const run = spawnSync('bun', ['-e', `
      const { loadModulesForCommand } = await import('./preflight.ts')
      const config = await loadModulesForCommand(${JSON.stringify(dir)}, 'tool')
      const loaded = new Set(Object.keys(require.cache))
      const serving = ['@protobase/server', '@protobase/server/internal', '@protobase/server/internal/project', '@protobase/server/internal/migrations', 'better-auth', '@protobase/workflows']
      console.log(JSON.stringify({
        apiPath: config.apiPath,
        preflight: loaded.has(require.resolve('./preflight.ts')),
        serving: serving.filter(name => loaded.has(require.resolve(name))),
      }))
    `], { cwd: fileURLToPath(new URL('.', import.meta.url)), encoding: 'utf8' })
    expect(run.status, run.stderr).toBe(0)
    expect(JSON.parse(run.stdout)).toEqual({ apiPath: '/api/v1', preflight: true, serving: [] })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

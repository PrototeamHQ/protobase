// Copied into an installed app. Resolve everything from that app, never from
// the workspace whose exports point at TypeScript sources.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { runCommand } from '@protobase/cli/runner'
import { AppError, HttpProblem, badRequest, configExports, defineTemplate, functionApp, listRecordsTool, pushMessage, tcpBridge } from '@protobase/server'
import { AppError as ConfigError } from '@protobase/server/internal/config'
import { mcpToolProviders } from '@protobase/server/internal'
import * as project from '@protobase/server/internal/project'

assert.equal(typeof AppError, 'function')
assert.equal(AppError, ConfigError)
assert.ok(badRequest('invalid', 'Invalid value') instanceof HttpProblem)
assert.equal(typeof mcpToolProviders, 'symbol')
assert.equal(mcpToolProviders, project.mcpToolProviders)
assert.equal(configExports, project.configExports)
assert.equal((await import('@protobase/server/function-app')).functionApp, functionApp)
assert.equal((await import('@protobase/server/tcp-bridge')).tcpBridge, tcpBridge)
assert.equal((await import('@protobase/server/template')).defineTemplate, defineTemplate)
assert.equal((await import('@protobase/server/notifications')).pushMessage, pushMessage)
assert.equal((await import('@protobase/server/tools')).listRecordsTool, listRecordsTool)

const mode = process.argv[2]
const prefix = mode === 'unbundled' ? '' : mode + '/'
assert.ok(import.meta.resolve('@protobase/server').endsWith('/dist/' + prefix + 'index.js'))
if (process.versions.bun) {
  // Include Vite's resolution of imports from the project's config.
  const result = await runCommand(['doctor', '--without-database'])
  assert.equal(result.exitCode, 0, result.stderr + result.stdout)
  // Exercise optional libraries even when the app has no use for them.
  const server = createRequire(import.meta.resolve('@protobase/server'))
  for (const id of ['@protobase/workflows', '@protobase/workflow-plugins']) await import(server.resolve(id))
  const files = Object.keys(server.cache)
  for (const name of ['server', 'layout', 'schema', 'query', 'workflows', 'workflow-plugins']) {
    const root = '/@protobase/' + name + '/dist/'
    const loaded = files.filter((file) => file.includes(root) && file.endsWith('.js'))
    assert.ok(loaded.length, name)
    for (const file of loaded) {
      const relative = file.split(root).at(-1)
      const folder = relative.split('/')[0]
      const actual = ['bundle', 'bytecode'].includes(folder) ? folder : 'unbundled'
      assert.equal(actual, mode, file)
    }
  }
}

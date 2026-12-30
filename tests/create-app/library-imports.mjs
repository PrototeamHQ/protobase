// Copied into an installed app. Resolve everything from that app, never from
// the workspace whose exports point at TypeScript sources.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

// Exercise the public definitions before the CLI or any startup entry can warm the cache.
const { AppError, HttpProblem, badRequest, defineEmail, defineFunction, defineJob, defineTool, subscription } = await import('@protobase/server')
assert.equal(defineEmail({ name: 'notice', subject: 'Notice', component: () => null }).name, 'notice')
assert.equal(defineTool({ name: 'check', description: 'Check', parameters: { type: 'object' }, run: async () => 'ok' }).name, 'check')
assert.equal(defineFunction(() => new Response()).kind, 'function')
assert.equal(defineJob({ name: 'check', run: async () => {} }).kind, 'job')
assert.equal(subscription('check', { events: ['*'], run: async () => {} }).kind, 'subscription')
const { jwtAuthenticator, withTrustedApps, deviceStore, historyStore, apnsSender, fcmSender, relaySender, webPushSender } = await import('@protobase/server')
assert.throws(() => jwtAuthenticator({}), /needs jwksUrl or keys/)
const authenticate = jwtAuthenticator({ jwksUrl: 'https://auth.example/keys' })
const trusted = withTrustedApps(authenticate, 'https://app.example', [{ issuer: 'https://other.example', roles: {} }])
assert.equal(typeof trusted, 'function')
assert.throws(() => withTrustedApps(authenticate, 'https://app.example', [{ issuer: 'https://app.example', roles: {} }]), /this app itself/)
assert.throws(() => apnsSender({}, { appId: '' }), /mobile.appId/)
const senders = [apnsSender({}, { appId: 'example' }), fcmSender({ projectId: 'example' }), relaySender({ url: new URL('https://relay.example') }), webPushSender({ publicKey: 'key' })]
assert.deepEqual(senders.map((sender) => sender.kinds), [['apns'], ['fcm'], ['relay'], ['web']])
assert.equal(senders[3].publicKey, 'key')
assert.throws(() => deviceStore(null, { schema: '!' }), /not a valid name/)
const devices = deviceStore(null)
const history = historyStore(null)
if (process.versions.bun) {
  const loaded = Object.keys(createRequire(import.meta.url).cache)
  const startup = /\/node_modules\/(?:hono|cron-parser|image-size|kysely|zod|ajv|jose|better-auth|@better-auth|@modelcontextprotocol|pg-boss|file-type|@react-email|@protobase\/(?:layout|schema|query|workflows|workflow-plugins))\//
  assert.deepEqual(loaded.filter((file) => startup.test(file)), [])
  if (process.argv[2] === 'unbundled') {
    const server = loaded.filter((file) => file.includes('/@protobase/server/dist/'))
    assert.ok(server.some((file) => file.endsWith('/functions/define-function.js')))
    assert.deepEqual(server.filter((file) => /\/(?:create-admin|jobs\/runtime|functions\/(?:invoke-function|on-target))\.js$/.test(file)), [])
  }
}

assert.equal(defineJob({ name: 'scheduled', schedule: '0 7 * * *', run: async () => {} }).kind, 'job')
assert.throws(() => defineJob({ name: 'invalid', schedule: 'invalid', run: async () => {} }), /not a cron schedule/)
const { PushMessageError } = await import('@protobase/server')
await assert.rejects(devices.listForUser(''), /device store needs a user id/)
await assert.rejects(history.countUnread(''), /history store needs a user id/)
for (const sender of senders) await assert.rejects(sender.send({ title: '' }, []), PushMessageError)
const { listResourcesTool } = await import('@protobase/server/tools')
assert.equal(listResourcesTool().name, 'list_resources')
const { functionApp } = await import('@protobase/server/function-app')
const { defineTemplate } = await import('@protobase/server/template')
const { pushMessage } = await import('@protobase/server/notifications')
const { storageProvider } = await import('@protobase/server/storage')
const { tcpBridge } = await import('@protobase/server/tcp-bridge')
assert.equal(typeof tcpBridge({ target: () => undefined }).withdraw, 'function')
assert.equal(typeof functionApp().fetch, 'function')
assert.equal(storageProvider({}, { PROTOBASE_FILES_PRIVATE: 'file:///tmp/files' }).name, 'private')
assert.throws(() => defineTemplate({ name: '!', subject: 'Invalid', body: () => null }), /must start/)
assert.throws(() => pushMessage({ title: '' }), PushMessageError)

const { runCommand } = await import('@protobase/cli/runner')
const { AppError: ConfigError } = await import('@protobase/server/internal/config')
const { mcpToolProviders } = await import('@protobase/server/internal')
const { configExports } = await import('@protobase/server/config-exports')
const project = await import('@protobase/server/internal/project')

assert.equal(typeof AppError, 'function')
assert.equal(AppError, ConfigError)
assert.ok(badRequest('invalid', 'Invalid value') instanceof HttpProblem)
assert.equal(typeof mcpToolProviders, 'symbol')
assert.equal(mcpToolProviders, project.mcpToolProviders)
assert.equal(configExports, project.configExports)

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
      const actual = folder === 'bundle' ? folder : 'unbundled'
      assert.equal(actual, mode, file)
    }
  }
}

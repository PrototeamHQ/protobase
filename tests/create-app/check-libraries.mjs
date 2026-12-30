import assert from 'node:assert/strict'
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const checkLibraries = async (cwd, run) => {
  const script = 'library-imports.mjs'
  copyFileSync(path.join(import.meta.dirname, script), path.join(cwd, script))
  // Make the project's loader and the CLI both resolve the server even for
  // a generated config that only imports the configuration helpers.
  const config = path.join(cwd, 'protobase.config.ts')
  writeFileSync(config, "import '@protobase/server'\n" + readFileSync(config, 'utf8'))
  const packages = path.join(cwd, 'node_modules/@protobase')
  const dist = path.join(packages, 'server/dist')
  const files = readdirSync(dist, { recursive: true })
  assert.ok(files.includes('index.d.ts'))
  assert.ok(!files.some((file) => /\.(map|jsc)$/.test(file)))
  for (const runtime of ['node', 'bun']) {
    await run(cwd, runtime, script, 'bundle')
    await run(cwd, runtime, '--conditions=protobase-unbundled', script, 'unbundled')
  }

  await run(cwd, 'bun', path.resolve(import.meta.dirname, '../../scripts/image-bytecode.mjs'), packages)
  await run(cwd, 'bun', script, 'bytecode')
  // In a process of its own, where the config is the first to import the server.
  await run(cwd, 'bun', 'node_modules/@protobase/cli/bin/protobase.mjs', 'build')
  // An incompatible bytecode header must leave the JS entry runnable.
  const cache = path.join(dist, 'bytecode/index.js.jsc')
  const bytes = readFileSync(cache)
  assert.ok(bytes.length > 4)
  bytes[0] ^= 0xff
  writeFileSync(cache, bytes)
  await run(cwd, 'bun', script, 'bytecode')
}

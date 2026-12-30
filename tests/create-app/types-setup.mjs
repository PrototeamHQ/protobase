import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Moves `app`, a new app that lists the framework and has its bun.lock, onto @protobase/types with the CLI of `tools`,
 * another project: it then installs only the types package and its own TypeScript, type-checks, and a second run
 * changes nothing.
 */
export const checkTypesSetup = async ({ app, tools, version, run }) => {
  const files = () => ['package.json', 'tsconfig.json', 'bun.lock'].map((file) => readFileSync(path.join(app, file), 'utf8'))
  const { devDependencies: before } = JSON.parse(files()[0])
  assert.ok(before['@protobase/cli'])
  const setUp = () => run(app, path.join(tools, 'node_modules/.bin/protobase'), 'types', '--setup')

  await setUp()
  const moved = files()
  const [manifest, tsconfig, lock] = moved
  const { dependencies, devDependencies } = JSON.parse(manifest)
  assert.equal(dependencies, undefined)
  assert.deepEqual(devDependencies, { '@protobase/types': `^${version}`, typescript: before.typescript })
  assert.deepEqual(JSON.parse(tsconfig), { extends: '@protobase/types/tsconfig.json' })
  assert.deepEqual(lock.match(/@protobase\/[\w-]+@/g), ['@protobase/types@'])
  await run(app, 'node_modules/.bin/tsc', '--noEmit')

  await setUp()
  assert.deepEqual(files(), moved)
}

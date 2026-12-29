// The serve runtime that `protobase build-serve` bundles into one file: `bun protobase-serve.js [serve] <bundle>`,
// `migrate <bundle>`, `migrate-release <bundle>`, `call`, `create-admin` and `token` (runtime-program.ts). It owns the
// process: environment, database pool, HTTP server and shutdown; the bundle only carries the config, the app and its
// migrations.
import type { IsAppFile } from '@protobase/server'
import { appFilesIn } from '../project/app-files'
import { tokenCommand } from '../users/token'
import { callOperation } from './call'
import { createAdminInBundle } from './create-admin'
import { provideHostModules } from './host-modules'
import { loadRuntimeBundle } from './load-bundle'
import { migrateBundle } from './migrate-bundle'
import { migrateRelease } from './migrate-release'
import { runtimeProgram } from './runtime-program'
import { serveBundlePath } from './serve-bundle-path'
import { startFailure } from './start-failure'

// The bundle's own files, once a command names it: an error thrown there is the app's.
let isAppFile: IsAppFile | undefined
const ofApp = (bundle: string) => {
  isAppFile = appFilesIn(bundle)
  return bundle
}

// Exits with 78 for a failure the app must fix, and 1 for any other (see startFailure).
const fail = (error: unknown) => {
  const { code, text } = startFailure(error, isAppFile)
  process.stderr.write(text)
  process.exit(code)
}

const out = (text: string) => process.stdout.write(text)

// Ends the process once stdout has written everything before it: a write to a pipe completes later.
const exitWhenWritten = (code = 0) => process.stdout.write('', () => process.exit(code))

provideHostModules()
await runtimeProgram({
  // The server runs until SIGTERM or SIGINT.
  serve: async (bundle) => {
    await serveBundlePath(ofApp(bundle), process.env, out)
  },
  migrate: (bundle) => migrateBundle(ofApp(bundle), process.env, out),
  // The auth store keeps a connection pool open, so the command ends the process itself.
  migrateRelease: async (bundle, { plan }) => {
    await migrateRelease(ofApp(bundle), process.env, out, plan)
    exitWhenWritten()
  },
  // The auth store keeps a connection pool open, so the command ends the process itself.
  createAdmin: async (bundle, email, options) => {
    await createAdminInBundle(ofApp(bundle), email, options, out)
    exitWhenWritten()
  },
  call: async (bundle, operation) => {
    const answer = await callOperation(operation, process.stdin, () => loadRuntimeBundle(bundle), (text) =>
      new Promise<void>((resolve) => process.stderr.write(text, () => resolve())),
    )
    out(`${JSON.stringify(answer)}\n`)
    exitWhenWritten('error' in answer ? 1 : 0)
  },
  token: (bundle, email, options) => {
    ofApp(bundle)
    return tokenCommand(() => loadRuntimeBundle(bundle), email, options, out)
  },
})
  .parseAsync(process.argv)
  .catch(fail)

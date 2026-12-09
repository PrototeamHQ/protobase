import { realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { appFilesUnder } from '@protobase/server'

// The file running this code: protobase-serve.js once `protobase build-serve` bundles the runtime into one file.
const runningFile = fileURLToPath(import.meta.url)

/**
 * The app's own files: those of the folder `location` is, or is in, such as a bundle's config module, by either path,
 * and of the folder a linked config module is in. `running`, the serve runtime, is never the app's, though
 * `protobase build-serve` writes it into the bundle folder by default.
 */
export const appFilesIn = (location: string, running = runningFile) => {
  const resolved = path.resolve(location)
  const isDir = statSync(resolved).isDirectory()
  const dir = isDir ? resolved : path.dirname(resolved)
  const linked = isDir ? realpathSync(resolved) : path.dirname(realpathSync(resolved))
  const inApp = appFilesUnder(dir, realpathSync(dir), linked)
  const runtime = new Set([running, realpathSync(running)])
  return (file: string) => !runtime.has(file) && inApp(file)
}

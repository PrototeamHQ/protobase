import { realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { appFilesUnder } from '@protobase/server'

/** The app's own files: those of the folder `location` is, or is in, such as a bundle's config module, by either path. */
export const appFilesIn = (location: string) => {
  const resolved = path.resolve(location)
  const dir = statSync(resolved).isDirectory() ? resolved : path.dirname(resolved)
  return appFilesUnder(dir, realpathSync(dir))
}

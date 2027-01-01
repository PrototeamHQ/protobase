import path from 'node:path'
import { readShell } from '../build/installed-shell'
import { shellReleasePaths } from './shell-release'
import type { StaticSite } from './static-site'

/** The environment variable naming a shell folder for `protobase serve`, instead of the installed @protobase/ui's. */
export const shellVariable = 'PROTOBASE_SHELL'

/** The folder of the server's own shell to serve a bundle with, an app's with a mobile section too: `PROTOBASE_SHELL`, else `installed`. */
export const ownShellDir = (env: Record<string, string | undefined>, installed: string | undefined) => (env[shellVariable] ? path.resolve(env[shellVariable]) : installed)

/**
 * The shell a server of its own shell `ownDir` serves a bundle with: its own, so the app follows the server's version
 * without a rebuild, with the mobile app's release its folder carries, if any; without one, the bundle's copy.
 */
export const servedShell = async (ownDir: string | undefined): Promise<{ shell?: NonNullable<StaticSite['shell']>; note: string }> => {
  if (ownDir === undefined) return { note: "the bundle's copy of the app" }
  const [own, release] = await Promise.all([readShell(ownDir), shellReleasePaths(ownDir)])
  return { shell: { dir: ownDir, paths: own.paths, ...(release && { release }) }, note: `the app of Protobase ${own.protobase} from ${ownDir}` }
}

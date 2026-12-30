import { existsSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { BundleShell } from '../bundle/manifest'
import { installedShellDir, prebuiltShellSourceMapsDir, readShell } from './installed-shell'

/**
 * The shell `protobase build` copies into a bundle, with its source maps' folder when `sourceMaps` asks for them: the
 * prebuilt one of the installed @protobase/ui, or, when the CLI runs from this repository's sources, one built from
 * them into the `scratch` folder, so it is never older than the code.
 */
export const shellForBuild = async (sourceMaps: boolean): Promise<{ dir: string; sourceMapsDir?: string; shell: BundleShell; scratch?: string }> => {
  if (installedShellDir) {
    if (sourceMaps && !existsSync(prebuiltShellSourceMapsDir)) throw new Error(`The installed @protobase/ui ships no source maps of its shell (${prebuiltShellSourceMapsDir}); install a version that does, or build without --source-maps`)
    const { native: _, ...shell } = await readShell(installedShellDir)
    return { dir: installedShellDir, ...(sourceMaps && { sourceMapsDir: prebuiltShellSourceMapsDir }), shell }
  }
  const { buildShell } = await import('./shell')
  const scratch = await mkdtemp(path.join(tmpdir(), 'protobase-shell-'))
  const dir = path.join(scratch, 'shell')
  const sourceMapsDir = sourceMaps ? path.join(scratch, 'source-maps') : undefined
  return { dir, ...(sourceMapsDir && { sourceMapsDir }), shell: await buildShell(dir, sourceMapsDir), scratch }
}

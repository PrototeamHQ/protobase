import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { BundleShell } from '../bundle/manifest'
import { uiEntry, uiPackageDir } from '../project/admin-app'

/** What a shell folder holds beside its files: the `ShellManifest`. */
export const shellManifestFile = 'protobase.shell.json'

/**
 * What protobase.shell.json says of the shell: the `BundleShell` a bundle's manifest copies, and the native packages it
 * runs on in the mobile app (those its release's @protobase/mobile pins, `pinnedNative`), which the fingerprint of its
 * mobile release names, so a host that serves it can fingerprint that release. A shell built before it names none.
 */
export type ShellManifest = BundleShell & { native?: Record<string, string> }

/** Where @protobase/ui's package ships its prebuilt shell, which `protobase build` copies and `protobase serve` serves. */
export const prebuiltShellDir = path.join(uiPackageDir, 'dist', 'shell')

/**
 * Where @protobase/ui's package ships the prebuilt shell's source maps: beside the shell, in the same layout, rather
 * than in it, so a server of the shell serves none and `protobase build --source-maps` copies them next to the scripts.
 */
export const prebuiltShellSourceMapsDir = path.join(uiPackageDir, 'dist', 'shell-source-maps')

/** The shell in `dir`, as its protobase.shell.json describes it. */
export const readShell = async (dir: string): Promise<ShellManifest> => {
  const file = path.join(dir, shellManifestFile)
  if (!existsSync(file)) throw new Error(`${dir} holds no shell: it has no ${shellManifestFile}`)
  return JSON.parse(await readFile(file, 'utf8')) as ShellManifest
}

/** The shell `protobase serve` has of its own: the installed @protobase/ui's, none when the CLI runs from sources. */
export const installedShellDir = path.extname(uiEntry) === '.js' ? prebuiltShellDir : undefined

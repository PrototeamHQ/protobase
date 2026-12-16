import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { releaseOrder, type ReleaseFile } from '@protobase/server/mobile-release'

/** The shell's manifest beside its files, which names when it was built. */
const shellManifest = 'protobase.shell.json'

/**
 * Every file of the built shell in `folder` (`@protobase/ui`'s `dist/shell`) by its path inside it, and the order of
 * its release, `[builtAt, 0]` from its manifest, as a host app's own copy of the same shell is ordered.
 */
export const readShell = async (folder: string): Promise<{ files: ReleaseFile[]; order: number[] }> => {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true })
  const files = await Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const full = path.join(entry.parentPath, entry.name)
        return { href: path.relative(folder, full).split(path.sep).join('/'), content: new Uint8Array(await readFile(full)) }
      }),
  )
  const manifest = files.find((file) => file.href === shellManifest)
  if (!manifest) throw new Error(`${folder} holds no ${shellManifest}: give the folder of a built shell`)
  const { builtAt } = JSON.parse(new TextDecoder().decode(manifest.content)) as { builtAt?: number }
  const order = releaseOrder({ builtAt })
  if (!order) throw new Error(`${path.join(folder, shellManifest)} names no build time`)
  return { files, order }
}

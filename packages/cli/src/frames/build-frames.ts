import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { frameConflicts, framesIn } from '@protobase/layout'
import { bundleFrame } from './bundle-frame'
import { findFrames } from './find-frames'
import type { FrameDeclaration } from './frame-declarations'
import { framePage } from './frame-page'
import { framesFolder } from './frames-folder'

/** Where a built frame's page lies in the bundle's public folder, and its SHA-256, which the app checks it by. */
export type BuiltFrameFile = { file: string; sha256: string }


/**
 * Builds every frame the config uses (`used`, its pages and views, the extensions' too) into its own page under
 * `public/frames/`, declared in the project or in one of the `extensions` folders, named by
 * its content's hash, so a new build is a new path and a browser or phone caches each by its hash. A frame the config
 * uses that no source file declares with literal strings, or two frames of one name declared otherwise, stop the
 * build. Returns each frame's page and hash, by name.
 */
export const buildFrames = async ({ projectDir, publicDir, used, ignore = [], extensions = [] }: { projectDir: string; publicDir: string; used: unknown; ignore?: string[]; extensions?: string[] }): Promise<Record<string, BuiltFrameFile>> => {
  const found = framesIn(used)
  const conflicts = frameConflicts(found)
  if (conflicts.length > 0) throw new Error(conflicts.join('\n'))
  const names = [...new Set(found.map(({ name }) => name))].sort()
  if (names.length === 0) return {}
  // The extensions' folders (`--extend`) declare frames as the project does, which its own declaration of a name overrides
  const declared = new Map<string, FrameDeclaration>()
  for (const dir of [...extensions, projectDir]) for (const [name, frame] of await findFrames(dir, ignore)) declared.set(name, frame)
  const missing = names.filter((name) => !declared.has(name))
  if (missing.length > 0) throw new Error(`The config draws ${missing.map((name) => `frame "${name}"`).join(', ')}, which no source file of the project declares with frame('Name', { bundle: './entry.tsx' })`)
  await mkdir(path.join(publicDir, framesFolder), { recursive: true })
  const built: Record<string, BuiltFrameFile> = {}
  for (const name of names) {
    const page = framePage(name, await bundleFrame(declared.get(name)!))
    const sha256 = createHash('sha256').update(page).digest('hex')
    const file = `${framesFolder}/${name}.${sha256.slice(0, 12)}.html`
    await writeFile(path.join(publicDir, file), page)
    built[name] = { file, sha256 }
  }
  return built
}

import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { manifestFile } from '../bundle/manifest'
import type { FrameDeclaration } from './frame-declarations'

const sourceFile = /\.[cm]?[jt]sx?$/

// Folders no frame is declared in: packages and hidden ones; a build's output, told by its manifest, is left out below
const skipped = (name: string) => name === 'node_modules' || name.startsWith('.')

const sourceFiles = async (dir: string, ignore: ReadonlySet<string>, modulesDir: string): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true })
  // A bundle's config module holds its frames' declarations again, as text of the build
  if (entries.some((entry) => entry.name === manifestFile)) return []
  // Only an explicitly scanned root can contribute a local module's frames.
  if (dir.startsWith(`${modulesDir}${path.sep}`) && entries.some((entry) => entry.name === 'module.ts' && (entry.isFile() || entry.isSymbolicLink()))) return []
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) return skipped(entry.name) || ignore.has(file) ? [] : sourceFiles(file, ignore, modulesDir)
      return entry.isFile() && sourceFile.test(entry.name) && !entry.name.includes('.test.') ? [file] : []
    }),
  )
  return nested.flat()
}

/**
 * The frames the project in `projectDir` declares, by name, read from its source files outside `ignore` (absolute
 * folders, such as the build's output). Two declarations of one name with different bundles are refused.
 */
export const findFrames = async (projectDir: string, ignore: string[] = []): Promise<Map<string, FrameDeclaration>> => {
  const frames = new Map<string, FrameDeclaration>()
  for (const file of await sourceFiles(projectDir, new Set(ignore.map((dir) => path.resolve(dir))), path.join(projectDir, 'modules'))) {
    const code = await readFile(file, 'utf8')
    if (!code.includes('@protobase/layout')) continue
    const { declaredFrames } = await import('./frame-declarations')
    for (const declared of declaredFrames(code, file)) {
      const seen = frames.get(declared.name)
      if (seen && seen.bundle !== declared.bundle) throw new Error(`frame "${declared.name}" is declared in ${seen.file} and ${declared.file} with different bundles; give each frame a name of its own`)
      frames.set(declared.name, declared)
    }
  }
  return frames
}

/** The frames the project declares and those of its extensions (`--extend`, their folders), a name the project's own first. */
export const findAllFrames = async (projectDir: string, extensions: readonly string[], ignore: string[] = []) => {
  const declared = new Map<string, FrameDeclaration>()
  for (const dir of [...extensions, projectDir]) for (const [name, frame] of await findFrames(dir, ignore)) declared.set(name, frame)
  return declared
}

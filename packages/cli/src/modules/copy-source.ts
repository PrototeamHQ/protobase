import { existsSync } from 'node:fs'
import { cp, lstat, mkdir, mkdtemp, readdir, realpath, rename, rm, rmdir } from 'node:fs/promises'
import path from 'node:path'

const inside = (root: string, file: string) => file.startsWith(`${root}${path.sep}`)

/** Copy a complete module before switching the config. The old config stays usable if the copy fails. */
export const withModuleCopy = async <T>(projectDir: string, from: string, destination: string, standalone: boolean, use: () => Promise<T>) => {
  const parent = path.dirname(destination)
  const root = await realpath(from)
  let existing = parent
  while (!existsSync(existing)) existing = path.dirname(existing)
  const project = await realpath(projectDir)
  const resolved = await realpath(existing)
  if (resolved !== project && !inside(project, resolved)) throw new Error(`${existing} points outside the app. Place the module folder in the app before ejecting.`)
  const firstCreated = await mkdir(parent, { recursive: true })
  const copied = async (file: string) => {
    const parts = path.relative(from, file).split(path.sep)
    if ((standalone && parts[0] === 'modules') || parts.some((part) => part === 'node_modules' || part === '.git')) return false
    if ((await lstat(file)).isSymbolicLink() && !inside(root, await realpath(file))) {
      throw new Error(`${file} links outside this module. Make the source self-contained before ejecting it.`)
    }
    return true
  }
  try {
    const staged = await mkdtemp(path.join(parent, '.eject-'))
    try {
      for (const child of await readdir(from)) {
        const file = path.join(from, child)
        if (await copied(file)) await cp(file, path.join(staged, child), { recursive: true, dereference: true, force: false, errorOnExist: true, filter: copied })
      }
      if (existsSync(destination)) throw new Error(`${destination} already exists. Import that copy or move it before ejecting again.`)
      await rename(staged, destination)
      try {
        return await use()
      } catch (error) {
        await rm(destination, { recursive: true, force: true })
        throw error
      }
    } finally {
      await rm(staged, { recursive: true, force: true })
    }
  } catch (error) {
    if (firstCreated) {
      for (let folder = parent; folder !== path.dirname(firstCreated); folder = path.dirname(folder)) {
        if (!await rmdir(folder).then(() => true, () => false)) break
      }
    }
    throw error
  }
}

import { StepError } from '@protobase/workflows'
import { isWithin, realPath } from '../../files/real-path'
import { isStoredPath } from './stored-path'

const node = async () => ({ fs: await import('node:fs/promises'), path: await import('node:path') })

/**
 * The real folder a local configuration's `dir` names inside the storage `root`, created when missing. Both the root
 * and the file providers' folders are taken as real paths, so a symlink cannot lead the root into a provider's files
 * (the run files and traces of the private one) nor `dir` out of the root; either refuses the step.
 */
export const localFolder = async (root: string, dir: unknown, providerDirs: readonly string[]) => {
  const { fs, path } = await node()
  if (!isStoredPath(dir)) throw new StepError('Storage.NotFound', 'The storage configuration has a folder outside the storage root')
  await fs.mkdir(root, { recursive: true })
  const realRoot = await realPath(path.resolve(root))
  for (const provider of providerDirs) {
    const realProvider = await realPath(path.resolve(provider))
    if (isWithin(realRoot, realProvider, path.sep) || isWithin(realProvider, realRoot, path.sep)) {
      throw new Error('workflows.storage.root overlaps the folder of a file provider; give it a folder of its own')
    }
  }
  const inside = (real: string) => real !== realRoot && isWithin(real, realRoot, path.sep)
  const outside = () => new StepError('Storage.NotFound', 'The storage configuration has a folder outside the storage root')
  const target = path.join(realRoot, dir)
  // Checked before the folder is made, so nothing is created outside the root, and again on the folder made.
  if (!inside(await realPath(target))) throw outside()
  await fs.mkdir(target, { recursive: true })
  const made = await fs.realpath(target)
  if (!inside(made)) throw outside()
  return made
}

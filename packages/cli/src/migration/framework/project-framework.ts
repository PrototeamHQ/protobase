import { configModules } from '../../config/project-modules'
import type { MergedConfig } from '../../config/merge-config'
import { protobaseVersion } from '../../version/version'
import type { FrameworkRun } from '../apply-migrations'
import { trialContractions } from '../older-code/trial'
import type { FrameworkTarget } from './framework-steps'
import { authTarget } from '../snapshot/auth-target'
import { readSnapshot } from '../snapshot/snapshot-file'

/**
 * What `migrate` brings the framework's schema to for `config`: the snapshot in `snapshotDir`, the project's folder or
 * a bundle's migrations, and the config's auth store and schema modules, with this version of Protobase; what the
 * steps take from older code is tried on the database at `url`.
 */
export const configFramework = async (config: MergedConfig, snapshotDir: string, url: string): Promise<FrameworkRun> => {
  const [snapshot, auth, modules] = await Promise.all([readSnapshot(snapshotDir), authTarget(config), configModules(config)])
  const contractions: FrameworkTarget['contractions'] = (sections, dropped) => trialContractions(url, sections, dropped)
  return { target: { snapshot, auth, modules, contractions }, protobaseVersion }
}

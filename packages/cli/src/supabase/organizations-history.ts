import { defaultRefusal, organizationRefusals } from '../migration/snapshot/auth-difference'
import type { AuthTarget } from '../migration/snapshot/auth-target'
import { snapshotFile, type Snapshot } from '../migration/snapshot/snapshot-file'

/**
 * Refuses what the import would lose of organizations by removing `snapshot`, before it writes anything: organizations
 * on before while the config (`target`) has them off or has no auth store, which the store its second run starts again
 * from the config no longer records, and a config that lacks what the snapshot's organizations need.
 */
export const refuseOrganizationsLoss = (snapshot: Snapshot, target: AuthTarget | undefined) => {
  if (snapshot.decisions.organizations.everOn && !target?.organizationsOn) {
    throw new Error(`${snapshotFile} records organizations on before, which the import would lose while the config has them off: turn them on in the config first`)
  }
  if (!target) return
  // The import removes the snapshot, so the run after it finds organizations turning on as for the first time.
  if (target.organizationsOn && !target.organizations) throw new Error(defaultRefusal('turn on'))
  const refusals = organizationRefusals(snapshot, target)
  if (refusals.length > 0) throw new Error(refusals.join('; '))
}

import type { StoppedSync } from '@protobase/client'
import type { NavGroup } from '../../app-shell/nav'
import type { MetaData } from '../../data/meta-data'
import { formatDateTime } from '../../format/date'
import { text } from './messages'

/** What happened to the sync of a resource, and what that means for its records. */
export const stoppedText = ({ resource, source, since, cause }: StoppedSync, resources: MetaData['resources']) =>
  text(cause === 'fewer' ? 'stoppedFewer' : 'stopped', { source: resources[resource]?.sync?.label ?? source, since: formatDateTime(Date.parse(since)), cause, sends: resources[resource]?.sync?.pushed.length ? 'yes' : 'no' })

/** The sidebar's groups, with the sign for a problem on the entries of the resources whose sync stopped. */
export const markStopped = (groups: NavGroup[], stopped: readonly StoppedSync[], resources: MetaData['resources']): NavGroup[] => {
  if (stopped.length === 0) return groups
  const problems = new Map(stopped.map((one) => [one.resource, stoppedText(one, resources)]))
  return groups.map((group) => ({ ...group, items: group.items.map((item) => (problems.has(item.id) ? { ...item, problem: problems.get(item.id)! } : item)) }))
}

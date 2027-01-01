import { parseDuration } from '../files/duration'
import type { Synced } from './synced'

/** How far a poll reads back over the one before, which is how late a source may show a change. */
export const overlapMs = ({ sync: { source } }: Pick<Synced, 'sync'>) => parseDuration(source.overlap ?? '2 minutes', `Sync source "${source.name}" overlap`)

/** How often everything of a resource is read again; undefined when it is not. */
export const recheckMs = ({ name, sync: { recheck } }: Pick<Synced, 'name' | 'sync'>) => (recheck === undefined ? undefined : parseDuration(recheck, `Resource "${name}": recheck`))

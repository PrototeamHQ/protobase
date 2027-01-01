import type { SyncDefinition } from '@protobase/schema'
import { parseDuration } from '../files/duration'

/** How far a poll reads back over the one before, which is how late a source may show a change. */
export const overlapMs = ({ sync: { source } }: { sync: SyncDefinition }) => parseDuration(source.overlap ?? '2 minutes', `Sync source "${source.name}" overlap`)

/** How often everything of a resource is read again; undefined when it is not. */
export const recheckMs = ({ name, sync: { recheck } }: { name: string; sync: SyncDefinition }) => (recheck === undefined ? undefined : parseDuration(recheck, `Resource "${name}": recheck`))

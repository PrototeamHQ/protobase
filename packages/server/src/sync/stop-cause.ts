import type { SyncStopCause } from '@protobase/schema/internal'
import type { SourceError } from './source-error'

/** Why a read that met this error fails, for people. */
export const causeOf = ({ status, kind, unreachable }: SourceError): SyncStopCause => {
  if (unreachable) return 'silent'
  if (status === 401) return 'credentials'
  if (status === 403) return 'rights'
  return kind === 'failed' ? 'error' : 'other'
}

import { syncStatusPath, type StoppedSync } from '@protobase/schema/internal'
import type { Transport } from './transport'

export type { RecordSync, StoppedSync, SyncItem, SyncRefused, SyncStopCause } from '@protobase/schema/internal'

/** The resources whose sync with an outside system stopped, of those the caller may list, in an app with a sync. */
export const syncStatusClient = (send: Transport) => async (): Promise<StoppedSync[]> =>
  ((await (await send({ method: 'GET', path: syncStatusPath(''), system: true })).json()) as { stopped: StoppedSync[] }).stopped

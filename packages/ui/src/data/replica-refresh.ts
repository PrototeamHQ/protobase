import type { MetaData } from './meta-data'

/** How often a page on a read replica reads `/meta` again, for how its replication stands. */
export const replicaRefreshMs = 15_000

/** How often `useMeta` reads `/meta` again by itself: every `replicaRefreshMs` on a read replica, else only when asked. */
export const metaRefreshInterval = (meta: MetaData | undefined) => (meta?.replica ? replicaRefreshMs : false)

const prefix = 'sync:'

/** What a sync writes as: the `via` of its actor. */
export const syncVia = (source: string) => `${prefix}${source}`

/** The source of the sync that writes as `via`; undefined for anyone else. */
export const sourceOfVia = (via: string) => (via.startsWith(prefix) ? via.slice(prefix.length) : undefined)

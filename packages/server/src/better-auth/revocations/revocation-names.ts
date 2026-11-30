import { generatedName } from '../names/identifier-length'

/** The longest a token of the app lives: `issueToken`'s longest lifetime, longer than a session's tokens. */
export const maxTokenTtlSeconds = 24 * 60 * 60

/**
 * The margin past the longest token lifetime an entry is kept: for the app's clock, which sets a token's `exp`, against
 * the database's, which stamps when an entry was first seen, and for a copy that went on with older reads for a while
 * (`staleMs`, or a read that failed).
 */
export const keptMarginSeconds = 5 * 60

/**
 * How long a token revocation is kept once the cleanup first saw it committed (`revocation-cleanup.ts`): past the
 * longest lifetime of a token issued before it, with the margin, so every token it refuses has expired before it goes.
 */
export const revocationKeptSeconds = maxTokenTtlSeconds + keptMarginSeconds

/** The triggers on the session and user tables, after the revocation table's name and `_`: the reads look for the user's. */
export const revocationTriggers = { session: 'session_ended', user: 'user_changed', organization: 'organizations_deleted' } as const

/** A function or trigger of the revocation table `table`: its name and `_` and `name`, shortened past 63 bytes. */
export const revocationRoutine = (table: string, name: string) => generatedName(`${table}_${name}`)

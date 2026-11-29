import { generatedName } from '../names/identifier-length'

/** The longest a token of the app lives: `issueToken`'s longest lifetime, longer than a session's tokens. */
export const maxTokenTtlSeconds = 24 * 60 * 60

/** How far the app's clock and the database's may be apart, which comparing a token's times with an entry's allows for. */
export const clockMarginSeconds = 5 * 60

/**
 * How long a token revocation is kept: past the longest token lifetime, with a margin for clocks, so every token it
 * refuses has expired before it goes. Written into the triggers of `token_revocation`: a change needs a new step.
 */
export const revocationKeptSeconds = maxTokenTtlSeconds + clockMarginSeconds

/** The triggers on the session and user tables, after the revocation table's name and `_`: the reads look for the user's. */
export const revocationTriggers = { session: 'session_ended', user: 'user_changed' } as const

/** A function or trigger of the revocation table `table`: its name and `_` and `name`, shortened past 63 bytes. */
export const revocationRoutine = (table: string, name: string) => generatedName(`${table}_${name}`)

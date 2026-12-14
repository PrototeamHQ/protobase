/**
 * Why a read gives no live token, sent in `Protobase-Live-Unavailable`: the table, the policy or filter that has no
 * form in the change stream with its class, why, and how to write it so it does. A client follows the table by
 * reading it again instead, and warns with this, unless `ended`: the access token's sign-in session ended, so nothing
 * follows the table for it, and a client stops following it.
 */
export type LiveUnavailable = { table: string; reason: string; hint: string; policy?: string; class?: 'B' | 'C'; filter?: true; ended?: true }

/** The response header that carries it. */
export const liveUnavailableHeader = 'Protobase-Live-Unavailable'

const hints = {
  B: "Compare the row with a claim of the access token instead, such as org_id = (auth.jwt() ->> 'org_id')::uuid, or send the table's changes to a private channel with realtime.broadcast_changes().",
  C: 'Compare a column of the row with a constant or a claim of the access token; keep anything else in a stored generated column, or in a column a job sets, such as is_published.',
  filter: 'Filter with eq, neq, in or is on a column, or with lt, lte, gt or gte on a number column.',
}

/** A policy of the table that has no form, of class B or C. */
export const policyUnavailable = (table: string, policy: string, policyClass: 'B' | 'C', reason: string): LiveUnavailable => ({ table, policy, class: policyClass, reason: `its policy "${policy}" ${reason}`, hint: hints[policyClass] })

/** The read's filter has no form. */
export const filterUnavailable = (table: string, reason: string): LiveUnavailable => ({ table, filter: true, reason: `the filter ${reason}`, hint: hints.filter })

/** Anything else that keeps the caller from a token, such as a caller who is no one or a column they may not select. */
export const callerUnavailable = (table: string, reason: string, hint: string): LiveUnavailable => ({ table, reason, hint })

/** A header's value as JSON, every character past ASCII escaped, as a header takes only those, such as a reason or a column's name. */
export const headerJson = (value: unknown) => JSON.stringify(value).replace(/[\u007f-￿]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)

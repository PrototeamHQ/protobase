import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { ConsentState } from '@protobase/schema/internal'
import type { ConsentChoice } from './consent-choice'
import { consentRecordsTable } from './consent-sql'

// The consent records, read and appended: never changed, so the latest row of a person is their choice now.

const table = sql.raw(consentRecordsTable)

export type { ConsentState }

type Row = { id: string; accepted: string[]; recorded_at: Date }

const stateOf = (row: Row | undefined): ConsentState | undefined =>
  row && { id: String(row.id), analytics: row.accepted.includes('analytics'), recordedAt: new Date(row.recorded_at).toISOString() }

/** Appends `choice`, made by the browser and, when known, the user; resolves to its record's id. */
export const recordConsent = async (db: Db, choice: ConsentChoice, by: { userId?: string; source: string }) => {
  const { rows } = await sql<{ id: string }>`insert into ${table} ("consent_id", "user_id", "accept_type", "accepted", "rejected", "revision", "given_at", "last_given_at", "source")
    values (${choice.consentId}, ${by.userId ?? null}, ${choice.acceptType}, ${choice.accepted}, ${choice.rejected}, ${choice.revision}, ${choice.givenAt}, ${choice.lastGivenAt}, ${by.source})
    returning "id"`.execute(db)
  return String(rows[0]!.id)
}

/** The user's latest choice, or `undefined` while they made none. */
export const latestOfUser = async (db: Db, userId: string) =>
  stateOf((await sql<Row>`select "id", "accepted", "recorded_at" from ${table} where "user_id" = ${userId} order by "id" desc limit 1`.execute(db)).rows[0])

/**
 * Links the choices a browser made before its person signed in to `userId`: the latest choice of `consentId` made
 * without a user, when it is newer than the user's own, is recorded again as theirs, so the proof of both stays.
 * Resolves to the user's latest choice after it.
 */
export const linkConsent = async (db: Db, consentId: string, userId: string) => {
  await sql`insert into ${table} ("consent_id", "user_id", "accept_type", "accepted", "rejected", "revision", "given_at", "last_given_at", "source")
    select "consent_id", ${userId}, "accept_type", "accepted", "rejected", "revision", "given_at", "last_given_at", 'linked at sign-in from record ' || "id"
    from ${table} anonymous
    where "consent_id" = ${consentId} and "user_id" is null
      and "id" > coalesce((select max("id") from ${table} where "user_id" = ${userId}), 0)
    order by "id" desc limit 1`.execute(db)
  return latestOfUser(db, userId)
}

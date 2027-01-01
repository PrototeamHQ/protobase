import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { SourceError } from './source-error'

const firstWaitMs = 10_000
const longestWaitMs = 5 * 60_000

/** Until when the source takes no requests, for every job and process; undefined when it does. */
export const blockedUntil = async (db: Db, source: string) =>
  (await sql<{ until: Date }>`select "blocked_until" as until from "sync"."sources" where "name" = ${source} and "blocked_until" > now()`.execute(db)).rows[0]?.until

/** Holds every request to the source for as long as it asks, or, when it does not say, twice as long each time in a row. A longer wait it asked for stays. */
export const block = async (db: Db, source: string, { waitMs }: SourceError) => {
  const { rows } = await sql<{ until: Date }>`insert into "sync"."sources" as s ("name", "blocked_until", "refusals") values (${source}, now() + ${waitMs ?? firstWaitMs}::float8 * interval '1 ms', 1)
    on conflict ("name") do update set "refusals" = s."refusals" + 1,
      "blocked_until" = greatest(s."blocked_until", now() + coalesce(${waitMs ?? null}::float8, least(${longestWaitMs}, ${firstWaitMs} * 2 ^ least(s."refusals", 10))::float8) * interval '1 ms')
    returning "blocked_until" as until`.execute(db)
  return rows[0]!.until
}

/** The source answered, so its next refusal starts at the shortest wait again. An answer to what was asked before it refused another request says nothing of that wait. */
export const answered = (db: Db, source: string) => sql`update "sync"."sources" set "refusals" = 0, "blocked_until" = null where "name" = ${source} and "refusals" > 0 and ("blocked_until" is null or "blocked_until" <= now())`.execute(db)

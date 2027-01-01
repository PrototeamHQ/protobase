import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { SyncPeople, SyncRow, SyncSource, SyncUser } from '@protobase/schema'
import { valueAt } from './map-row'
import { nextPlace, type Place } from './next-place'
import type { SourceClient } from './source-client'
import { SourceError } from './source-error'

/** Who the people of a source are here: the app's user by the source's id, and the person by the app's user. */
export type People = { userOf: ReadonlyMap<string, string>; personOf: ReadonlyMap<string, SyncUser> }

/** The app's user ids by address, of those who have an account here. */
export type MatchUsers = NonNullable<SyncPeople['match']>

/** What reading the people of a source needs. `match` is the app's sign-in, for a source that does not say. */
export type AskPeople = { db: Db; client: SourceClient; signal: AbortSignal; match?: MatchUsers }

const nobody: People = { userOf: new Map(), personOf: new Map() }

type Stored = { id: string; email: string | null; name: string | null; user_id: string | null }

type Asked = { ids: readonly string[]; userIds: readonly string[] }

const stored = async (db: Db, source: string, { ids, userIds }: Asked) =>
  (await sql<Stored>`select "id", "email", "name", "user_id" from "sync"."people" where "source" = ${source} and ("id" = any(${ids}) or "user_id" = any(${userIds}))`.execute(db)).rows

const textAt = (row: SyncRow, path: string | undefined) => {
  const value = path === undefined ? undefined : valueAt(row, path)
  return typeof value === 'number' || (typeof value === 'string' && value !== '') ? String(value) : null
}

// Every page of the source's people, however many there are.
const readAll = async ({ client, signal }: AskPeople, people: SyncPeople) => {
  const all: Omit<Stored, 'user_id'>[] = []
  let at: Place = { cursor: null, last: null, skip: 0, repeats: 0 }
  for (;;) {
    const { body } = await client.read(people.path, people.ask?.({ skip: at.skip, ...(at.cursor !== null && { cursor: at.cursor }), ...(at.last && { last: at.last }) }) ?? {}, signal)
    const rows = valueAt(body, people.rows)
    if (!Array.isArray(rows)) throw new SourceError('refused', `The answer of ${people.path} has no list at "${people.rows}"`)
    for (const row of rows as SyncRow[]) {
      const id = textAt(row, people.id)
      if (id !== null) all.push({ id, email: textAt(row, people.email)?.toLowerCase() ?? null, name: textAt(row, people.name) })
    }
    const { more, place } = nextPlace({ ...people, key: { from: people.id, into: '' } }, at, body, rows)
    if (!people.ask || !more) return all
    at = place
  }
}

// Who is no longer listed keeps their name, for what they changed, but is nobody here any more.
const refresh = async (asking: AskPeople, { name, users }: SyncSource) => {
  const people = await readAll(asking, users!)
  const emails = [...new Set(people.flatMap(({ email }) => email ?? []))]
  const ours = emails.length > 0 ? await (users!.match ?? asking.match)!(emails) : {}
  const matched = people.map((one) => ({ ...one, user_id: (one.email !== null && ours[one.email]) || null }))
  await asking.db.transaction().execute(async (trx) => {
    await sql`update "sync"."people" set "user_id" = null where "source" = ${name} and not "id" = any(${matched.map(({ id }) => id)})`.execute(trx)
    await sql`insert into "sync"."people" ("source", "id", "email", "name", "user_id") select distinct on (v."id") ${name}, v.* from jsonb_to_recordset(${JSON.stringify(matched)}::jsonb) as v("id" text, "email" text, "name" text, "user_id" text)
      on conflict ("source", "id") do update set "email" = excluded."email", "name" = excluded."name", "user_id" = excluded."user_id"`.execute(trx)
    await sql`update "sync"."sources" set "people_at" = now() where "name" = ${name}`.execute(trx)
  })
}

// Read again each day and, for someone who is not known yet such as a new colleague, at most every ten minutes.
const isDue = async (db: Db, source: string, missing: boolean) =>
  (await sql`select 1 from "sync"."sources" where "name" = ${source} and "people_at" > now() - ${missing ? '10 minutes' : '1 day'}::interval`.execute(db)).rows.length === 0

const asPeople = (rows: readonly Stored[]): People => {
  const matched = rows.flatMap(({ id, email, name, user_id: userId }) => (userId === null || email === null ? [] : [{ id, email, userId, ...(name !== null && { name }) }]))
  return { userOf: new Map(matched.map((one) => [one.id, one.userId])), personOf: new Map(matched.map((one) => [one.userId, one])) }
}

/** Who the source's people are here, with those of `ids`, the source's, and `userIds`, the app's, who are known. */
export const peopleOf = async (asking: AskPeople, source: SyncSource, { ids = [], userIds = [] }: { ids?: readonly (string | undefined)[]; userIds?: readonly (string | null)[] }): Promise<People> => {
  const asked: Asked = { ids: [...new Set(ids.filter((id) => id !== undefined))], userIds: [...new Set(userIds.filter((id) => id !== null))] }
  if (!source.users || asked.ids.length + asked.userIds.length === 0) return nobody
  const known = await stored(asking.db, source.name, asked)
  const missing = asked.ids.some((id) => !known.some((one) => one.id === id)) || asked.userIds.some((id) => !known.some((one) => one.user_id === id))
  if (!(await isDue(asking.db, source.name, missing))) return asPeople(known)
  await refresh(asking, source)
  return asPeople(await stored(asking.db, source.name, asked))
}

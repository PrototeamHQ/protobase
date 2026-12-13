import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import { quoteIdent } from '../changes/capture-sql'
import type { OrganizationMembership } from './change-commands'
import { departuresTable } from './organization-members-sql'

const outbox = (changes: string) => sql.raw(`${quoteIdent(changes)}."outbox"`)
const departures = sql.raw(departuresTable)

/** By organization, the people who left it whose departure a dispatch still counts, as the member table's trigger recorded them. */
export const departuresOf = async (db: Db, organizations: readonly string[]): Promise<OrganizationMembership> => {
  const found: OrganizationMembership = new Map()
  if (organizations.length === 0) return found
  const { rows } = await sql<{ organization: string; user: string }>`select organization, "user" from ${departures} where organization = any(${organizations}::text[])`.execute(db)
  for (const { organization, user } of rows) {
    const users = found.get(organization)
    if (users) users.push(user)
    else found.set(organization, [user])
  }
  return found
}

/**
 * Marks these people's departures settled once the relay took their moves: through the last change the outbox holds
 * now, whose dispatch may have read the organization's members without them.
 */
export const settleDepartures = async (db: Db, changes: string, pairs: ReadonlyArray<{ organization: string; user: string }>) => {
  if (pairs.length === 0) return
  await sql`update ${departures} as d set settled_through = (select coalesce(max(o."id"), 0) from ${outbox(changes)} as o)
    from unnest(${pairs.map((pair) => pair.organization)}::text[], ${pairs.map((pair) => pair.user)}::text[]) as p (organization, "user")
    where d.organization = p.organization and d."user" = p."user" and d.settled_through is null`.execute(db)
}

/** Drops the settled departures whose changes up to `settled_through` were all dispatched: no later dispatch needs them. */
export const pruneDepartures = (db: Db, changes: string) =>
  sql`delete from ${departures} where settled_through < coalesce((select min("id") from ${outbox(changes)}), 9223372036854775807)`.execute(db)

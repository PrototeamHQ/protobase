import { sql } from 'kysely'
import type { Db } from '@protobase/query'
import type { SyncSource } from '@protobase/schema'
import { logging } from './sync-log'
import type { Synced } from './synced'

/** Holds the changes made here of these resources until a poll of each works. */
export const holdResources = (db: Db, resources: readonly Synced[]) =>
  sql`update "sync"."resources" set "held_at" = clock_timestamp() where "resource" = any(${resources.map(({ name }) => name)})`.execute(db)

/** The same for every resource of a source: what the sending of one change met, all would. */
export const holdSource = (db: Db, { name }: SyncSource) => sql`update "sync"."resources" set "held_at" = clock_timestamp() where "source" = ${name}`.execute(db)

/** Lets the changes of a resource go once a poll that began at `since` worked, unless something held them after. */
export const release = (db: Db, { name }: Synced, since: Date) => sql`update "sync"."resources" set "held_at" = null where "resource" = ${name} and "held_at" < ${since}`.execute(db)

/** Whether the changes of a resource wait; those of one that no poll has read yet do too. */
export const isHeld = async (db: Db, { name }: Synced) =>
  (await sql`select 1 from "sync"."resources" where "resource" = ${name} and "held_at" is null`.execute(db)).rows.length === 0

/** Logs of each change that waits for the source, once, that it does, and why. */
export const logHeld = (db: Db, synced: Synced) =>
  logging(synced, 'held', sql`"sync"."pending" p where p."resource" = ${synced.name} and p."state" = 'waiting'
    and not exists (select 1 from "sync"."log" l where l."change" = p."id" and l."event" = 'held' and l."transaction" = p."transaction")`, {
    reason: sql`coalesce((select r."error" from "sync"."reads" r where r."resource" = ${synced.name} and r."failed_at" is not null order by r."failed_at" limit 1), 'Waits until a poll works again')`,
  }).execute(db)

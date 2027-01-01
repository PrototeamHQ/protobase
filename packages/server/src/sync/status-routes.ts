import { Hono } from 'hono'
import { sql } from 'kysely'
import type { StoppedSync } from '@protobase/schema/internal'
import type { Deps } from '../deps'
import { requestAccess } from '../request-access'
import type { AdminEnv } from '../types'

/** `GET /`: the resources whose sync stopped, of those the caller may list. What the source answered is only in the admins' list, as it may hold anything. */
export const syncStatusRoutes = (deps: Deps) => {
  const app = new Hono<AdminEnv>()
  app.get('/', async (c) => {
    const session = c.get('session')
    const { rows } = await sql<StoppedSync>`select "resource", r."source", to_char(min(f."failed_at") at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "since", coalesce((array_agg(f."cause" order by f."failed_at"))[1], 'other') as "cause"
      from "sync"."reads" f join "sync"."resources" r using ("resource") where f."failed_at" is not null group by 1, 2 order by 1`.execute(deps.db)
    const listed = await Promise.all(rows.map(async ({ resource }) => {
      const entry = deps.registry.find(resource)
      return entry?.model.sync !== undefined && (await requestAccess(deps, entry, session)).resolved.operations.list
    }))
    return c.json({ stopped: rows.filter((_, index) => listed[index]) }, 200, { 'Cache-Control': 'no-store' })
  })
  return app
}

import { Hono } from 'hono'
import { sql } from 'kysely'
import { z } from 'zod'
import type { Db } from '@protobase/query'
import { effectiveRoles, globalRoles, parseAppRoles } from '../better-auth/organizations/app-roles'
import { managesMembers } from '../better-auth/organizations/store'
import type { Deps } from '../deps'
import { readJson } from '../functions/read-json'
import { badRequest, forbidden, notFound } from '../problem'
import { writeTransaction } from '../transactions'
import type { AdminEnv, Session } from '../types'
import { namedKey, parseRight, type Path, type Right } from './path'
import { branch, namedConditions, variants } from './predicate'
import { underRecord } from './under-record'

const part = z.union([z.string(), z.number().int()])
const selector = z.array(z.union([part, z.array(part)]))
const change = z.strictObject({ memberId: z.string().min(1), right: selector, delegable: z.boolean().optional(), all: z.boolean().optional() })
const list = z.strictObject({
  memberId: z.string().min(1).optional(), path: selector.optional(),
  after: z.object({ memberId: z.string(), right: selector }).optional(), limit: z.number().int().min(1).max(100).default(50),
})

const denied = () => forbidden('grant-forbidden', 'Only a member manager with this right may give or take it away')

// Re-read and lock the manager's current roles. Even a token issued before a demotion cannot pass a lost role on.
const manager = async (trx: Db, deps: Deps, session: Session) => {
  if (!session.organization || session.anonymous || session.client || session.signIn?.staff) throw denied()
  const organization = session.organization.id
  const user = deps.grantNames!.table('user')
  const member = deps.grantNames!.table('member')
  const m = member.columns
  const { rows: [actor] } = await sql<{ id: string | null; role: string | null; app: unknown; global: string }>`
    select m.id, m.${m.role} as role, m.${m.app_roles} as app, u.${user.columns.role} as global
    from ${user} u left join lateral (
      select * from ${member} where ${m.user_id} = u.id and ${m.organization_id} = ${organization} for share
    ) m on true where u.id = ${session.user.id} for share of u`.execute(trx)
  if (!actor) throw denied()
  const global = globalRoles(actor.global)
  if (!managesMembers(global, actor.role === null ? undefined : { role: actor.role })) throw denied()
  const held = effectiveRoles(global, parseAppRoles(actor.app))
  const roles = session.user.roles.filter((role) => held.includes(role))
  return { organization, member, actor: actor.id, user: { ...session.user, roles } }
}

type Manager = Awaited<ReturnType<typeof manager>>

// Lock every named record and the links between them against deletion or a move until the grant commits.
// A wildcard suffix includes future rows and need not have an example yet.
const lockPath = async (trx: Db, organization: string | number, path: Path, keys: (ReturnType<typeof namedKey> | undefined)[]) => {
  const { tables, conditions } = branch(path, organization)
  const where = [...conditions, ...namedConditions(path, keys)]
  const { rows } = await sql`select 1 from ${sql.join(tables)} where ${sql.join(where, sql` and `)} for share`.execute(trx)
  if (!rows.length) throw notFound('There is no live record at this path')
}

const authorize = async (trx: Db, deps: Deps, caller: Manager, input: z.infer<typeof change>, giving: boolean) => {
  const { path, action, entry, keys } = parseRight(deps.registry, input.right)
  if (!input.all && path.some((node, i) => !keys[i] && node.keyTypes.length === 1 && node.keyTypes[0] === 'text')) {
    throw badRequest('reserved-key', 'The text key "*" cannot be named. For a wildcard over text keys, send all: true.')
  }
  if (!deps.accessOptions.roles!.holds!(caller.user, `${entry.name}.${action}`, entry.model)) {
    if (!caller.actor) throw denied()
    const wanted = variants(path, keys.map((_, i) => sql`${JSON.stringify(input.right[2 * i + 1])}::jsonb`), action)
    const { rows } = await sql`select from record_access.grants where membership_id = ${caller.actor}
      and delegable and "right" in (${wanted}) for share`.execute(trx)
    if (!rows.length) throw denied()
  }
  const length = keys.findLastIndex((key) => key !== undefined) + 1
  if (giving && length) await lockPath(trx, caller.organization, path.slice(0, length), keys.slice(0, length))
}

const changeGrant = async (trx: Db, deps: Deps, caller: Manager, input: z.infer<typeof change>, giving: boolean) => {
  const { organization, member } = caller
  const { rows: [target] } = await sql<{ id: string; user: string }>`
    select id, ${member.columns.user_id} as "user", set_config('record_access.actor', ${String(caller.user.id)}, true)
    from ${member} where id = ${input.memberId} and ${member.columns.organization_id} = ${organization} for share`.execute(trx)
  if (!target) throw notFound('No such membership in this organization')
  await authorize(trx, deps, caller, input, giving)
  const right = JSON.stringify(input.right)
  const write = giving
    ? sql`insert into record_access.grants values (${target.id}, ${right}::jsonb, ${input.delegable === true}) on conflict do nothing`
    : sql`delete from record_access.grants where membership_id = ${target.id} and "right" = ${right}::jsonb`
  const { rows } = await sql`${write} returning membership_id`.execute(trx)
  return rows.length ? target.user : undefined
}

const readGrants = async (trx: Db, deps: Deps, caller: Manager, { memberId, path, after, limit }: z.infer<typeof list>) => {
  const { member, organization } = caller
  if (!memberId && !path) throw badRequest('missing-selector', 'Give a memberId or a record path')
  const conditions = [
    sql`m.${member.columns.organization_id} = ${organization}`,
    ...(memberId ? [sql`g.membership_id = ${memberId}`] : []),
    ...(after ? [sql`(g.membership_id, g."right") > (${after.memberId}, ${JSON.stringify(after.right)}::jsonb)`] : []),
  ]
  if (path) {
    const record = underRecord(deps.registry, organization, path)
    await lockPath(trx, organization, record.path, record.keys)
    conditions.push(record.where)
  }
  const { rows } = await sql<{ memberId: string; right: Right; delegable: boolean }>`
    select g.membership_id as "memberId", g."right", g.delegable from record_access.grants g
    join ${member} m on m.id = g.membership_id where ${sql.join(conditions, sql` and `)}
    order by g.membership_id, g."right" limit ${limit + 1}`.execute(trx)
  const last = rows[limit - 1]
  return { grants: rows.slice(0, limit), ...(last && rows.length > limit && { next: { memberId: last.memberId, right: last.right } }) }
}

export const grantRoutes = (deps: Deps, refresh: (db: Db, users: string[]) => Promise<void>) => {
  const app = new Hono<AdminEnv>()
  for (const operation of ['grant', 'revoke'] as const) {
    app.post('/' + operation, async (c) => {
      const input = await readJson(c.req.raw, change)
      const changed = await writeTransaction(deps.db, deps.statementTimeoutMs, async (trx) => {
        const caller = await manager(trx, deps, c.get('session'))
        const user = await changeGrant(trx, deps, caller, input, operation === 'grant')
        if (user) await refresh(trx, [user])
        return Boolean(user)
      })
      return c.json({ changed })
    })
  }
  app.post('/list', async (c) => {
    const input = await readJson(c.req.raw, list)
    return c.json(await writeTransaction(deps.db, deps.statementTimeoutMs, async (trx) =>
      readGrants(trx, deps, await manager(trx, deps, c.get('session')), input)))
  })
  return app
}

import { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defineRoles, f, resource } from '@protobase/schema'
import { openSnapshotDb } from '../../../test-support/sql-snapshot'
import { signTestToken, testAuthenticator } from '../../../test-support/server'
import { createAdmin } from '../src/create-admin'
import { captureSchemaSql, commentsSchemaSql, jobsSchemaSql } from '../src/internal/migrations'
import type { Authenticator } from '../src/types'

// The history and comments of a record of no organization, for who reads it: a role that reads every organization, or
// one the resource's own rule names. The bounce links to an app of organization 1.
const apps = resource('apps').table('apps').fields({ id: f.integer().readOnly(), organization_id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id).tenant((r) => r.organization_id)
const bounces = resource('bounces')
  .table('bounces')
  .fields({ id: f.integer().readOnly(), organization_id: f.integer().optional().readOnly(), address: f.text(), app_id: f.relation('apps').optional() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .access({ readWithoutOrganization: (ctx) => ctx.user?.roles?.includes('postmaster') ?? false })
  .history()
  .comments()
const roles = defineRoles<'apps' | 'bounces'>({
  admin: ['*'],
  postmaster: ['bounces.read', 'apps.read'],
  support: ['bounces.read.all_organizations'],
  lead: ['bounces.read.all_organizations', 'apps.read.all_organizations'],
})

// Every role is held globally
const authenticate: Authenticator = async (request) => {
  const session = await testAuthenticator(request)
  return { ...session, globalRoles: async () => session.user.roles }
}

const commentUsers = { names: async () => ({}), search: async () => [], roles: async () => [], email: async () => undefined }

let db: Kysely<any>
let app: ReturnType<typeof createAdmin>
beforeAll(async () => {
  const pg = await openSnapshotDb('empty')
  const change = (tenant: string, address: string) => `('bounces', '1', ${tenant}, 'create', null, '{"id": 1, "address": "${address}", "app_id": 7}', '["address", "app_id"]', 1, '2026-01-01')`
  await pg.exec(`
    create table apps (id integer primary key, organization_id integer not null, name text not null);
    create table bounces (id integer primary key, organization_id integer, address text not null, app_id integer);`)
  for (const sql of [jobsSchemaSql(), captureSchemaSql([bounces.toModel()]), commentsSchemaSql()]) await pg.exec(sql)
  await pg.exec(`
    insert into apps values (7, 1, 'Shop');
    insert into bounces values (1, null, 'lost@example.com', 7), (2, 2, 'theirs@example.com', null);
    insert into changes.history (resource, record_key, tenant_id, operation, before, after, changed, transaction, at) values ${change('null', 'lost@example.com')}, ${change("'2'", 'kept under another tenant')};
    insert into comments.comments (resource, record_key, tenant_id, author_id, body, mentions, created_at) values ('bounces', '1', null, 'u1', 'Seen it', '[]', '2026-01-01'), ('bounces', '1', '2', 'u1', 'Not about this one', '[]', '2026-01-01');`)
  db = new Kysely({ dialect: pg.dialect })
  app = createAdmin({ resources: [apps, bounces], db, authenticate, commentUsers, options: { roles } })
})
afterAll(async () => { await db.destroy() })

const get = async (role: string, path: string, tenant?: number) => {
  const response = await app.request(`/api/v1/bounces/${path}`, { headers: { authorization: `Bearer ${signTestToken({ roles: [role], ...(tenant && { tenant }) })}` } })
  return { status: response.status, body: await response.json() }
}

describe('the history and comments of a record of no organization', () => {
  it('are read by a role that reads every organization and by who the rule names, with or without one open', async () => {
    for (const role of ['postmaster', 'support', 'lead']) {
      for (const tenant of [undefined, 1]) {
        const history = await get(role, '1:history', tenant)
        expect(history.body.items.map((item: { after: { address: string } }) => item.after.address), role).toEqual(['lost@example.com'])
        const comments = await get(role, '1:comments', tenant)
        expect(comments.body.items.map((item: { body: string }) => item.body), role).toEqual(['Seen it'])
      }
    }
  })

  it('name no app the reader may not open', async () => {
    const link = async (role: string, tenant?: number) => [(await get(role, '1', tenant)).body.app_id, (await get(role, '1:history', tenant)).body.items[0].after.app_id]
    expect(await link('lead')).toEqual([7, 7])
    expect(await link('support')).toEqual([null, undefined])
    expect(await link('support', 1)).toEqual([null, undefined])
  })

  it('are not found by anyone else, nor those of a record of another organization', async () => {
    for (const path of ['1', '1:history', '1:comments']) expect((await get('admin', path, 1)).status, path).toBe(404)
    for (const role of ['postmaster', 'support', 'lead']) for (const path of ['2', '2:history', '2:comments']) expect((await get(role, path, 1)).status, `${role} ${path}`).toBe(404)
  })
})

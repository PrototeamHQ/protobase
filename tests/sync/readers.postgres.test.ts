import { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { defineRoles, f, resource, syncSource } from '@protobase/schema'
import { createAdmin } from '@protobase/server'
import { captureSchemaSql } from '@protobase/server/internal/migrations'
import { openPostgresDatabase, postgresTemplateReady, statementTimeoutMs, type PostgresDatabase } from '../../test-support/postgres-database'

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 })

const crm = syncSource({ name: 'crm', label: 'CRM', url: 'http://127.0.0.1:1', every: '1 day' })
const companies = resource('companies').table('companies').fields({ id: f.integer().readOnly(), organization_id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id).tenant((r) => r.organization_id)
const contacts = resource('contacts').table('contacts')
  .fields({ id: f.integer().readOnly(), organization_id: f.integer().optional().readOnly(), external_id: f.text().optional().readOnly(), email: f.text(), score: f.integer(), company_id: f.relation('companies').optional() })
  .primaryKey((r) => r.id)
  .tenant((r) => r.organization_id)
  .sync(crm, {
    path: 'contacts', rows: 'rows', key: { from: 'id', into: 'external_id' }, everything: () => ({}), changed: () => ({}),
    map: { email: 'email', score: 'score', company_id: { from: 'company', to: (company) => ({ company }) } },
    push: { update: ({ key, body }) => ({ method: 'PATCH', path: `contacts/${key}`, body }) },
  })
// Of a contact of no organization, staff see less than of their own: no score, and no company they may not read.
const roles = defineRoles<'contacts' | 'companies'>({
  staff: ['contacts.read', 'contacts.update', 'companies.read', { 'contacts.read.all_organizations': { fields: ['organization_id', 'email', 'company_id'] } }],
})

describe.skipIf(!(await postgresTemplateReady('jobs')))('who reads the changes a source does not have yet', () => {
  let pg: PostgresDatabase
  let db: Kysely<any>
  let app: Awaited<ReturnType<typeof createAdmin>>

  beforeAll(async () => {
    pg = await openPostgresDatabase('jobs')
    db = new Kysely({ dialect: pg.dialect })
    await pg.exec(`create table companies (id integer primary key, organization_id integer not null, name text not null);
      create table contacts (id integer primary key, organization_id integer, external_id text unique, email text not null, score integer not null, company_id integer references companies);
      create index on contacts (company_id);`)
    await pg.exec(captureSchemaSql([companies.toModel(), contacts.toModel()]))
    await pg.exec(`insert into companies values (7, 2, 'Elsewhere'), (8, 1, 'Ours');
      insert into contacts values (1, null, 'a', 'one@crm.test', 1, null), (2, 1, 'b', 'two@crm.test', 1, null), (3, 2, 'c', 'three@crm.test', 1, null);
      update contacts set email = 'new@crm.test', score = 2, company_id = case when id = 2 then 8 else 7 end;`)
    const authenticate = async () => ({ user: { id: 'user-ada', roles: ['staff'] }, tenant: 1, globalRoles: async () => ['staff'] })
    app = await createAdmin({ resources: [contacts, companies], db, authenticate, options: { roles, statementTimeoutMs } })
  })
  afterAll(async () => {
    await db.destroy()
    await pg.close()
  })

  const fields = async (id: number) => {
    const response = await app.request(`/api/v1/contacts/${id}:sync`)
    return response.ok ? ((await response.json()) as { items: { field: string }[] }).items.map((one) => one.field) : response.status
  }

  it('shows the fields they read of that record, as the record does', async () => {
    expect(await fields(2)).toEqual(['company_id', 'email', 'score'])
    expect(await fields(1)).toEqual(['email'])
    expect(await fields(3)).toBe(404)
  })
})

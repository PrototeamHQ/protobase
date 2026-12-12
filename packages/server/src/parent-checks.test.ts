import { describe, expect, it } from 'vitest'
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler, type RawBuilder } from 'kysely'
import { f, resource } from '@protobase/schema'
import type { Deps } from './deps'
import { parentChain } from './parent-chain'
import { decidedKey, parentsBefore, parentsWritten } from './parent-checks'
import { pathKey } from './parent-access'
import { buildRegistry } from './registry'
import { requestAccess } from './request-access'
import { parentChanged, parentRewritten, refusedByParent } from './write-checks'

const db = new Kysely<never>({ dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => new DummyDriver(), createIntrospector: (k) => new PostgresIntrospector(k), createQueryCompiler: () => new PostgresQueryCompiler() } })

const id = f.integer().readOnly()
const version = f.integer().readOnly()
const orgs = resource('orgs').table('orgs').fields({ id, name: f.text().filterable(), version }).primaryKey((r) => r.id).access({ update: () => 'name != "closed"' })
const teams = resource('teams').table('teams').fields({ id, org_id: f.relation('orgs'), version }).primaryKey((r) => r.id).parent((r) => r.org_id, 'update')
const vaults = resource('vaults').table('vaults').fields({ id, name: f.text(), version }).primaryKey((r) => r.id).access({ update: (_, vault) => vault!.name !== 'closed' })
const people = resource('people').table('people').fields({ id, team_id: f.relation('teams'), vault_id: f.relation('vaults').optional(), version }).primaryKey((r) => r.id)
  .parent((r) => r.team_id, 'update')
  .parent((r) => r.vault_id, 'update')

const registry = buildRegistry([orgs, teams, vaults, people])
const deps = { registry, accessOptions: {}, settingsResources: new Set(), hooks: [] } as unknown as Deps
const ann = { user: { id: 'ann', roles: ['admin'] } }
const compiled = (statements: RawBuilder<unknown>[]) => statements.map((statement) => statement.compile(db))

const setup = async () => {
  const access = await requestAccess(deps, registry.find('people')!, ann)
  const chain = (await parentChain(access, { operation: 'delete', key: [1], ifMatch: '*' }))!
  return { access, chain }
}

describe('parent checks in a write batch', () => {
  it('lock each parent with the conditions its rules give, then its own parents through it, in path key order', async () => {
    const { access, chain } = await setup()
    const vault = { resource: 'vaults', need: 'update' as const, value: 7, etag: '"v0123"' }
    const [teamOutcome, teamRaise, orgOutcome, , vaultChanged, vaultRaise, vaultOutcome] = compiled(parentsBefore(chain, access, [{ team_id: 3, vault_id: 7 }], new Map([[decidedKey({ key: pathKey('vaults', [7]), access: 'update' }), vault]])))
    expect(teamOutcome!.sql).toBe(`select set_config($1, case when exists (select from "teams" as t where "id" = $2 for no key update) then 'pass' else 'fail' end, true)`)
    expect(teamRaise!.sql).toContain(`errcode = '${refusedByParent}'`)
    expect(orgOutcome!.sql).toContain(`(select t."org_id" from "teams" as t where "id" = $2) is null or exists (select from "orgs" as t where "id" = (select t."org_id" from "teams" as t where "id" = $3) and `)
    expect(orgOutcome!.sql).toContain(' for no key update)')
    // A parent decided in code must keep its ETag as read
    expect(vaultChanged!.sql).toContain(`exists (select from "vaults" as t where "id" = $2 and left(encode(sha256(convert_to(coalesce("version"::text, 'null'), 'UTF8')), 'hex'), 32) in ($3) for no key update)`)
    expect(vaultRaise!.sql).toContain(`errcode = '${parentChanged}'`)
    expect(vaultOutcome!.sql).toContain(`exists (select from "vaults" as t where "id" = $2 for no key update)`)
  })

  it('check the parents of the row as written, one decided in code only as decided, its ETag unchanged', async () => {
    const { access, chain } = await setup()
    const [team, , , , vault, vaultRaise, vaultAllowed, vaultRefused] = compiled(parentsWritten(chain, access, [], new Map([[decidedKey({ key: pathKey('vaults', [7]), access: 'update' }), { resource: 'vaults', need: 'update' as const, value: 7, etag: '"v1"' }]])))
    expect(team!.sql).toContain(`case when (select t."team_id" from "people" as t where (t."id") = (select w."id" from json_populate_record(null::"people", `)
    expect(vault!.sql).toMatch(/case when \(select t\."vault_id" from "people" as t where .+\) is null or \(\(select t\."vault_id" .+\) = \$\d+ and exists \(select from "vaults" as t where "id" = \$\d+ and left\(encode\(sha256.+ in \(\$\d+\) for no key update\)\) then/)
    expect(vaultRaise!.sql).toContain(`errcode = '${parentRewritten}'`)
    // and, unchanged, its conditions are checked again on the parent as the write left it
    expect(vaultAllowed!.sql).toMatch(/is null or \(\(select t\."vault_id" .+\) = \$\d+ and exists \(select from "vaults" as t where "id" = \$\d+ for no key update\)\) then/)
    expect(vaultRefused!.sql).toContain(`errcode = '${refusedByParent}'`)
  })

  it('keep no row of a tenant-scoped parent for a session without a tenant, and still pass a record that names none', async () => {
    const spaces = resource('spaces').table('spaces').fields({ id, org: f.text(), version }).primaryKey((r) => r.id).tenant((r) => r.org)
    const notes = resource('notes').table('notes').fields({ id, space_id: f.relation('spaces').optional(), version }).primaryKey((r) => r.id).parent((r) => r.space_id, 'read')
    const scoped = buildRegistry([spaces, notes])
    const access = await requestAccess({ ...deps, registry: scoped } as Deps, scoped.find('notes')!, ann)
    const chain = (await parentChain(access, { operation: 'create', body: { space_id: 5 } }))!
    const [named] = compiled(parentsBefore(chain, access, [{ space_id: 5 }], new Map()))
    expect(named!.sql).toContain(`exists (select from "spaces" as t where "id" = $2 and false for key share)`)
    const [written] = compiled(parentsWritten(chain, access, [], new Map()))
    expect(written!.sql).toMatch(/case when \(select t\."space_id" from "notes" as t where .+\) is null or exists \(select from "spaces" as t where .+ and false for key share\) then/)
  })

  it('lock a parent the records only read FOR KEY SHARE, unless it has a rollup over their table', async () => {
    const spaces = resource('spaces').table('spaces').fields({ id, note_count: f.integer().rollup({ from: 'notes', via: 'space_id', fn: 'count' }), version }).primaryKey((r) => r.id)
    const child = (name: string, table = name) => resource(name).table(table).fields({ id, space_id: f.relation('spaces'), version }).primaryKey((r) => r.id).parent((r) => r.space_id, 'read')
    const registry = buildRegistry([spaces, child('notes'), child('tags'), child('drafts', 'notes')])
    const lockOf = async (name: string) => {
      const access = await requestAccess({ ...deps, registry } as Deps, registry.find(name)!, ann)
      const chain = (await parentChain(access, { operation: 'create', body: { space_id: 5 } }))!
      return compiled(parentsBefore(chain, access, [{ space_id: 5 }], new Map()))[0]!.sql.match(/for (key share|no key update)\)/)![0]
    }
    expect(await lockOf('tags')).toBe('for key share)')
    expect(await lockOf('notes')).toBe('for no key update)')
    expect(await lockOf('drafts')).toBe('for no key update)')
  })

  it('pass a parent of the row as written that the checks before the write checked, and check one in its place', async () => {
    const { access, chain } = await setup()
    const [team] = compiled(parentsWritten(chain, access, [{ team_id: 3 }, { team_id: 4 }], new Map()))
    expect(team!.sql).toMatch(/^select set_config\(\$1, case when nullif\(nullif\(\(select t\."team_id" from "people" as t where .+\), \$\d+\), \$\d+\) is null or exists \(select from "teams" as t where "id" = nullif\(nullif\(/)
    expect(team!.parameters).toContain(3)
    expect(team!.parameters).toContain(4)
  })
})

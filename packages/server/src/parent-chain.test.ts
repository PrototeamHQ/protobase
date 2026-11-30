import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import type { Deps } from './deps'
import { parentChain } from './parent-chain'
import { buildRegistry } from './registry'
import { requestAccess } from './request-access'
import type { WriteRequest } from './write-shared'

const id = f.integer().readOnly()
const version = f.integer().readOnly()

// Projects name a team, teams an org, whose rule is a row filter; safes name a vault, which decides in code, with a
// version column, and boxes a safe; boards decide in code, without one
const orgs = resource('orgs').table('orgs').fields({ id, name: f.text().filterable(), version }).primaryKey((r) => r.id).access({ update: () => 'name != "closed"' })
const teams = resource('teams').table('teams').fields({ id, org_id: f.relation('orgs'), version }).primaryKey((r) => r.id).parent((r) => r.org_id, 'update')
const projects = resource('projects').table('projects').fields({ id, team_id: f.relation('teams'), version }).primaryKey((r) => r.id).parent((r) => r.team_id, 'update')
const vaults = resource('vaults').table('vaults').fields({ id, name: f.text(), version }).primaryKey((r) => r.id).access({ update: (_, vault) => vault!.name !== 'closed' })
const safes = resource('safes').table('safes').fields({ id, vault_id: f.relation('vaults'), version }).primaryKey((r) => r.id).parent((r) => r.vault_id, 'update')
const boxes = resource('boxes').table('boxes').fields({ id, safe_id: f.relation('safes'), version }).primaryKey((r) => r.id).parent((r) => r.safe_id, 'update')
const boards = resource('boards').table('boards').fields({ id, name: f.text() }).primaryKey((r) => r.id).access({ read: (_, board) => board!.name !== 'hidden' })
const cards = resource('cards').table('cards').fields({ id, board_id: f.relation('boards'), version }).primaryKey((r) => r.id).parent((r) => r.board_id, 'read')
const folders = resource('folders').table('folders').fields({ id, parent_id: f.relation('folders').optional(), version }).primaryKey((r) => r.id).parent((r) => r.parent_id, 'update')

const registry = buildRegistry([orgs, teams, projects, vaults, safes, boxes, boards, cards, folders])
const deps = { registry, accessOptions: {}, settingsResources: new Set(), hooks: [] } as unknown as Deps
const ann = { user: { id: 'ann', roles: ['admin'] } }
const chainOf = async (name: string, request: WriteRequest) => parentChain(await requestAccess(deps, registry.find(name)!, ann), request)

const update = { operation: 'update' as const, key: [1], body: { version: 1 }, ifMatch: '*' }

describe('parentChain', () => {
  it('resolves each parent, and the parents of one the write needs to update', async () => {
    const chain = (await chainOf('projects', update))!
    expect(chain.map(({ field, need, inCode }) => ({ field, need, inCode }))).toEqual([{ field: 'team_id', need: 'update', inCode: false }])
    expect(chain[0]!.parents.map(({ field, inCode, parents }) => ({ field, inCode, parents }))).toEqual([{ field: 'org_id', inCode: false, parents: [] }])
  })

  it('takes a record-level rule on a direct parent with an ETag column, which the read decides on', async () => {
    expect((await chainOf('safes', update))!.map((node) => node.inCode)).toEqual([true])
    expect(await chainOf('safes', { operation: 'create', body: { vault_id: 1 } })).toHaveLength(1)
  })

  it('keeps the transaction for a rule the read cannot decide on, and for a resource met twice on the way up', async () => {
    // A rule on a parent's parent, on a parent without an ETag column, and on a parent a create leaves to a default
    expect(await chainOf('boxes', update)).toBeUndefined()
    expect(await chainOf('cards', update)).toBeUndefined()
    expect(await chainOf('safes', { operation: 'create', body: {} })).toBeUndefined()
    // and an update that moves the record to another parent decided in code, which the read does not know
    expect(await chainOf('safes', { ...update, body: { vault_id: 2 } })).toBeUndefined()
    expect(await chainOf('folders', update)).toBeUndefined()
  })
})

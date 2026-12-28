import { describe, expect, it } from 'vitest'
import { defineRoles, f, resource } from '@protobase/schema'
import { settingsStoreNames } from '../better-auth/store/offline/settings-names'
import { captureSchemaSql } from '../changes/capture-schema-sql'
import { defineFunction } from '../functions/define-function'
import { functionGate } from '../functions/function-gate'
import { buildRegistry } from '../registry'
import { moduleDifference } from '../schema-modules/module-difference'
import { neededModules } from '../schema-modules/needed-modules'
import { grantModule } from './module'

const plain = resource('apps').table('apps').fields({ id: f.integer() }).primaryKey((r) => r.id).actionCapabilities({ deploy: 'Deploy' })
const apps = plain.recordGrants({ actions: ['deploy'] })
const base = { views: [], signIn: true, jobs: [] }
const authStore = settingsStoreNames({ organizations: { enabled: true }, generateUserId: 'uuid', tables: { prefix: 'app_' } })

describe('record grants are opt-in', () => {
  it('adds no module to apps without a declaration', () => {
    expect(neededModules({ ...base, models: [plain.toModel()], authStore }).record_grants).toBeUndefined()
  })

  it('captures a resource with grants without planning an auth migration', () => {
    const capture = captureSchemaSql([apps.live().toModel()])
    expect(capture).toContain('on "apps"')
    expect(capture).not.toContain('record_access')
  })

  it('rejects an app with organizations off', () => {
    expect(() => neededModules({ ...base, models: [apps.toModel()], authStore: settingsStoreNames({ organizations: { enabled: false } }) })).toThrow('organization membership')
  })

  it('writes one migration using the configured store and cleanup on the resource table', () => {
    const input = neededModules({ ...base, models: [apps.toModel()], authStore }).record_grants!
    const migration = moduleDifference(grantModule, input, undefined)
    expect(migration.tables).toContain('membership_id uuid not null references "auth"."app_member" (id) on delete cascade')
    expect(migration.objects).toContain('after delete on "apps"')
    expect(migration.objects).toContain('security definer set search_path = pg_catalog, pg_temp')
    expect(migration.tables).toContain('security definer set search_path = pg_catalog, pg_temp')
    expect(migration.tables).toContain('revoke execute on function record_access.changed() from public')
    expect(migration.objects).toContain('revoke execute on function record_access."forget_apps"() from public')
    expect(moduleDifference(grantModule, input, migration.model).sql).toBeUndefined()
  })

  it('revokes a resource’s own rights when it remains only as the parent of grantable records', () => {
    const child = resource('branches').table('branches').fields({ id: f.integer(), app_id: f.relation('apps') })
      .primaryKey((r) => r.id).recordGrants({ actions: ['read'], parent: (r) => r.app_id })
    const input = (parent: typeof plain) => neededModules({ ...base, models: [parent.toModel(), child.toModel()], authStore }).record_grants!
    const before = moduleDifference(grantModule, input(apps), undefined)
    const retired = moduleDifference(grantModule, input(plain), before.model)
    expect(retired.objects).toContain(`delete from record_access.grants where "right" ->> -3 = 'apps';`)
    // Cleanup stays on through the app SQL, on this table and on one it moves to.
    expect(retired.tables).toBeUndefined()
    expect(moduleDifference(grantModule, input(plain.table('moved_apps')), before.model).tables).toBeUndefined()
    expect(moduleDifference(grantModule, input(plain), retired.model).sql).toBeUndefined()
  })

  it('saves a key identity that no other key columns share, whatever their names', () => {
    const identity = (first: string, second: string) => {
      const pairs = resource('pairs').table('pairs').fields({ left: f.text().column(first), right: f.text().column(second) }).primaryKey((r) => [r.left, r.right]).recordGrants({ actions: ['read'] })
      const input = neededModules({ ...base, models: [pairs.toModel()], authStore }).record_grants!
      return /comment on function record_access\."forget_pairs"\(\) is (.+);/.exec(moduleDifference(grantModule, input, undefined).objects!)![1]
    }
    expect(identity('a, b', 'c')).toBe(`'{"keyTypes":["text","text"],"columns":["a, b","c"]}'`)
    expect(identity('a', 'b, c')).toBe(`'{"keyTypes":["text","text"],"columns":["a","b, c"]}'`)
  })

  it('only admits a target with a body schema, capability and grantable action', () => {
    const capability = apps.actionCapability('deploy')
    expect(() => defineFunction({ target: 'id', capability }, () => new Response())).toThrow('body schema')
    const access = { roles: defineRoles({ user: [] }), findResource: buildRegistry([plain]).find, grantNames: authStore.names }
    expect(() => functionGate('publish', { target: 'id' }, access)).toThrow('protected capability')
    expect(() => functionGate('publish', { target: 'id', capability }, access)).toThrow('recordGrants')
    const candidate = functionGate('publish', { target: 'id', capability }, { ...access, findResource: buildRegistry([apps]).find })
    const user = { id: 'one', roles: ['user'] }
    expect(candidate({ user })).toBe(false)
    expect(candidate({ user, organization: { id: 'org' } })).toBe(true)
  })
})

import { sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { defineRoles, f, resource, view } from '@protobase/schema'
import { createAdmin, defineFunction } from '@protobase/server'
import { openPostgresDatabase, postgresTemplateReady, statementTimeoutMs } from '../../test-support/postgres-database'
import { as, testAuthenticator } from '../../test-support/server'
import '../../test-support/load-server'

const workspaces = resource('workspaces').table('workspaces')
  .fields({ id: f.integer(), deployments: f.integer() }).primaryKey((r) => r.id)
  .actionCapabilities({ deploy: 'Deploy' })
const deploy = workspaces.actionCapability('deploy')
const roles = defineRoles({
  viewer: ['workspaces.read'],
  operator: ['workspaces.read', deploy],
})
const workspaceView = view<typeof workspaces>('workspaces').actions((a) => [
  a.flow('deploy', { label: 'Deploy', steps: [{ call: 'deploy-workspace' }] }),
])

describe.skipIf(!(await postgresTemplateReady('empty')))('resource actions on Postgres', () => {
  it('offers the flow only to callers who can run it and refuses a direct call before it writes', async () => {
    const database = await openPostgresDatabase('empty')
    await database.exec(`
      create table workspaces (id integer primary key, deployments integer not null);
      insert into workspaces values (1, 0);
    `)
    const app = await createAdmin({
      db: database.db,
      authenticate: testAuthenticator,
      resources: [workspaces],
      views: [workspaceView],
      functions: {
        'deploy-workspace': defineFunction({ capability: deploy }, async (_request, { db }) => {
          await sql`update workspaces set deployments = deployments + 1 where id = 1`.execute(db)
          return new Response(null, { status: 204 })
        }),
      },
      options: { roles, statementTimeoutMs },
    })
    const actions = async (role: string) => {
      const response = await app.request('/api/meta', { headers: as(undefined, role) })
      expect(response.status).toBe(200)
      const body = await response.json() as { views: { resource: string; actions: { name: string }[] }[] }
      return body.views.find((entry) => entry.resource === 'workspaces')?.actions.map((action) => action.name)
    }
    const call = (role: string) => app.request('/api/functions/deploy-workspace', { method: 'POST', headers: as(undefined, role) })
    const deployments = async () => (await sql<{ deployments: number }>`select deployments from workspaces where id = 1`.execute(database.db)).rows[0]?.deployments

    try {
      expect(await actions('viewer')).toEqual([])
      expect(await actions('operator')).toContain('deploy')
      const denied = await call('viewer')
      expect(denied.status).toBe(403)
      expect(await denied.json()).toMatchObject({ type: 'urn:protobase:problem:function-forbidden' })
      expect(await deployments()).toBe(0)
      expect((await call('operator')).status).toBe(204)
      expect(await deployments()).toBe(1)
    } finally {
      await app.stopHolding()
    }
  })
})

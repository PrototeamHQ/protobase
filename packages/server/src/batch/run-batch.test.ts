import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { f, resource } from '@protobase/schema'
import type { Deps } from '../deps'
import { badRequest, HttpProblem } from '../problem'
import { buildRegistry } from '../registry'
import type { Session, WriteCheck } from '../types'
import { runBatch } from './run-batch'

const isAdmin = (ctx: { user?: { roles?: readonly string[] } }) => ctx.user?.roles?.includes('admin') ?? false

const notes = resource('notes')
  .table('notes')
  .fields({ id: f.integer().readOnly().dbDefault(), url: f.text() })
  .primaryKey((r) => r.id)

const hooks = resource('webhook_subscriptions')
  .table('webhook_subscriptions')
  .fields({ id: f.integer().readOnly().dbDefault(), url: f.text() })
  .primaryKey((r) => r.id)
  .access({ create: isAdmin, update: isAdmin })

const registry = buildRegistry([notes, hooks])
const member: Session = { user: { id: 'u1', roles: ['member'] } }
const admin: Session = { user: { id: 'a1', roles: ['admin'] } }

// Kysely over a driver that answers the first insert with a row, so the second op can resolve its { $ref } before failing.
const stubDb = (inserted: Record<string, unknown>) =>
  new Kysely<any>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new (class extends DummyDriver {
        override async acquireConnection() {
          return {
            executeQuery: async <R>() => ({ rows: [inserted as R] }),
            streamQuery: async function* () {},
          }
        }
      })(),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  })

describe('runBatch write checks', () => {
  it('refuses an unauthorized create or update before running any outside-address check', async () => {
    const check = vi.fn<WriteCheck>(async () => {})
    const deps = { registry, writeChecks: [check], accessOptions: {}, settingsResources: new Set() } as unknown as Deps

    await expect(runBatch(deps, member, [{ op: 'create', resource: 'webhook_subscriptions', data: { url: 'http://internal.test/hook' } }])).rejects.toMatchObject({ status: 403, extras: { operation: 0, op: 'create', resource: 'webhook_subscriptions' } })
    await expect(runBatch(deps, member, [{ op: 'update', resource: 'webhook_subscriptions', key: 1, data: { url: 'http://internal.test/hook' } }])).rejects.toMatchObject({ status: 403, extras: { operation: 0, op: 'update', resource: 'webhook_subscriptions' } })
    expect(check).not.toHaveBeenCalled()
  })

  it('re-runs writeChecks after resolving { $ref } values so refs cannot bypass URL checks', async () => {
    const seen: unknown[] = []
    const check: WriteCheck = async ({ resource: name, body }) => {
      if (name !== 'webhook_subscriptions' || typeof body !== 'object' || body === null) return
      const { url } = body as { url?: unknown }
      if (typeof url !== 'string') return
      seen.push(url)
      if (url.includes('169.254.169.254')) throw badRequest('invalid-webhook-subscription', 'private address refused')
    }
    const deps = {
      db: stubDb({ id: 1, url: 'http://169.254.169.254/latest' }),
      registry,
      writeChecks: [check],
      hooks: [],
      accessOptions: {},
      settingsResources: new Set(),
      statementTimeoutMs: 0,
      audit: { push: () => {} },
      report: () => {},
    } as unknown as Deps

    const error = await runBatch(deps, admin, [
      { op: 'create', ref: 'note', resource: 'notes', data: { url: 'http://169.254.169.254/latest' } },
      { op: 'create', resource: 'webhook_subscriptions', data: { url: { $ref: 'note', field: 'url' } } },
    ]).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(HttpProblem)
    expect(error).toMatchObject({ status: 400, detail: 'private address refused', extras: { operation: 1, op: 'create', resource: 'webhook_subscriptions' } })
    expect(seen).toEqual(['http://169.254.169.254/latest'])
  })
})

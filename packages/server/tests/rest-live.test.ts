import { beforeAll, describe, expect, it } from 'vitest'
import { f, resource, type ResourceModel } from '@protobase/schema'
import type { Caller } from '../src/api-keys/resolve-caller'
import type { LiveTokens } from '../src/live/token/live-tokens'
import type { Db } from '@protobase/query'
import type { Entry } from '../src/registry'
import { callerSettings } from '../src/rest/caller-settings'
import { mintLive, planLive } from '../src/rest/live/rest-live-token'
import { parseFilter } from '../src/rest/parse-filter'
import { applySettings } from '../src/rest/rest-context'
import { snapshotReadTransaction } from '../src/transactions'
import { restUsers } from '../../../test-support/fixtures/rest-ddl'
import { openSnapshotDb } from '../../../test-support/sql-snapshot'

// A live token of a supabase-js read, minted from the table's read policies for the caller's role and claims, on the
// rest template's tables: its own todos for a person, none for a visitor, a message either side of which they are,
// every public profile, and none of a table whose policy reads other rows.
const entryOf = (table: string): Entry => ({ model: resource(table).table(table).fields({ id: f.bigint() }).primaryKey((r) => r.id).toModel() as ResourceModel }) as Entry

const alice: Caller = { role: 'authenticated', claims: { sub: restUsers.alice, session_id: 's1', role: 'authenticated' } }
const visitor: Caller = { role: 'anon', claims: { role: 'anon' } }
const expiresAt = new Date('2026-08-01T01:00:00Z')

// A sealer that keeps the subscription it would seal, so the test reads the condition.
const sealed: unknown[] = []
const tokens = { sealRows: async (_trx: Db, _subject: unknown, read: unknown) => (sealed.push(read), 'token') } as unknown as LiveTokens

let db: Db

beforeAll(async () => {
  db = (await openSnapshotDb('rest')).db
})

// The token's subscription, or why there is none, as the read with `filters` would mint it.
const mint = async (caller: Caller, table: string, filters: [string, string][] = []) => {
  sealed.length = 0
  const subject = caller.role === 'anon' ? { anonymous: true as const, expiresAt } : { user: restUsers.alice, session: 's1', expiresAt }
  const live = await snapshotReadTransaction(db, 5000, async (trx) => {
    const plan = await planLive(trx, entryOf(table), subject, caller.role)
    await applySettings(trx, callerSettings(caller))
    return 'unavailable' in plan ? plan : mintLive(trx, plan, filters.map(([key, value]) => parseFilter(key, value)), tokens)
  })
  return 'token' in live ? sealed[0] : live
}

describe('live tokens of supabase-js reads', () => {
  it("carries a person's own rows, as the table's policy for their role keeps them, with the read's filter", async () => {
    expect(await mint(alice, 'todos', [['done', 'eq.false']])).toMatchObject({ resource: 'todos', where: { and: [{ eq: ['user_id', restUsers.alice] }, { eq: ['done', false] }] } })
    expect(await mint(alice, 'messages')).toMatchObject({ resource: 'messages', where: { or: [{ eq: ['sender_id', restUsers.alice] }, { eq: ['receiver_id', restUsers.alice] }] }, fields: ['id', 'sender_id', 'receiver_id', 'body'] })
  })

  it("says the table's key and the types of the columns the caller may select, for a client to read the changes with", async () => {
    const plan = await snapshotReadTransaction(db, 5000, (trx) => planLive(trx, entryOf('messages'), { user: restUsers.alice, session: 's1', expiresAt }, 'authenticated'))
    expect(plan.shape).toEqual({ key: ['id'], columns: { id: 'int8', sender_id: 'uuid', receiver_id: 'uuid', body: 'text' } })
  })

  it("carries every row of a table everyone reads, and none for a role no policy lets in", async () => {
    expect(await mint(visitor, 'profiles')).toEqual({ resource: 'profiles', fields: ['id', 'username', 'full_name', 'website'] })
    expect(await mint(visitor, 'todos')).toMatchObject({ resource: 'todos', where: { and: [{ is_null: 'id' }, { not: { is_null: 'id' } }] } })
  })

  it('gives none, saying why and how to rewrite it, for a policy that reads other rows and a filter with no form', async () => {
    expect(await mint(alice, 'comments')).toEqual({
      unavailable: { table: 'public.comments', policy: 'comments on todos one sees', class: 'B', reason: 'its policy "comments on todos one sees" reads other rows with EXISTS (...)', hint: expect.stringContaining('claim of the access token') },
      shape: { key: ['id'], columns: { id: 'int8', todo_id: 'int8', author_id: 'uuid', body: 'text', likes: 'int4' } },
    })
    expect(await mint(alice, 'todos', [['title', 'like.*milk*']])).toEqual({ unavailable: { table: 'public.todos', filter: true, reason: 'the filter uses like, which the change stream has no form of', hint: expect.stringContaining('eq, neq, in or is') } })
  })
})

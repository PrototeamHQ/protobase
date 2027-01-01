import { Hono } from 'hono'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Db } from '@protobase/query'
import type { Caller } from '../src/api-keys/resolve-caller'
import { createErrorHandler } from '../src/error-handler'
import { channelAccess } from '../src/realtime/channel-access'
import { joinKey } from '../src/relay/join-key'
import { supabaseJoinRoutes } from '../src/relay/supabase-join-route'
import { openSnapshotDb } from '../../../test-support/sql-snapshot'

// The app authorizing a supabase-js page's relay socket into a topic's channel: any public topic, a private one as the
// policies on realtime.messages let the caller read and send there, and no private one on a database without the table.
const ticketKey = 'supabase-join-test-ticket-key-0123456'

// Supabase's roles, auth.uid() and realtime.messages with realtime.topic(): alice and bob hear the room, alice alone
// sends, and dave sees only who is there.
const supabaseLike = `
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
create schema auth;
create function auth.uid() returns text language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '') $f$;
grant usage on schema auth to anon, authenticated;
create schema realtime;
create table realtime.messages (topic text not null, extension text not null, payload jsonb, event text, private boolean,
  updated_at timestamp not null default now(), inserted_at timestamp not null default now(), id uuid not null default gen_random_uuid(), primary key (id, inserted_at));
create function realtime.topic() returns text language sql stable as $f$ select nullif(current_setting('realtime.topic', true), '')::text $f$;
alter table realtime.messages enable row level security;
grant usage on schema realtime to anon, authenticated;
grant select, insert on realtime.messages to anon, authenticated;
create policy "members hear the room" on realtime.messages for select to authenticated using (realtime.topic() = 'room' and (select auth.uid()) in ('alice', 'bob'));
create policy "alice sends to the room" on realtime.messages for insert to authenticated with check (realtime.topic() = 'room' and (select auth.uid()) = 'alice');
create policy "dave sees who is in the room" on realtime.messages for select to authenticated using (realtime.topic() = 'room' and extension = 'presence' and (select auth.uid()) = 'dave');
`

const person = (sub: string): Caller => ({ role: 'authenticated', claims: { sub, session_id: `session-${sub}`, role: 'authenticated' } })
const visitor: Caller = { role: 'anon', claims: { role: 'anon' } }

// The join as a request from `caller`, with what it sent the relay.
const joining = (db: Db) => {
  const sessions = vi.fn(async () => 1)
  const app = new Hono()
  app.onError(createErrorHandler())
  let caller: Caller = visitor
  app.route('/', supabaseJoinRoutes({ caller: async () => caller, access: channelAccess({ db, statementTimeoutMs: 5000 }), sessions, ticketKey, report: () => {} }))
  const join = async (who: Caller, body: Record<string, unknown>) => {
    caller = who
    const response = await app.request('/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: response.status, body: await response.json() }
  }
  return { join, sessions }
}

describe('the join of a supabase-js topic on a database without realtime.messages', () => {
  let db: Db
  beforeAll(async () => {
    db = (await openSnapshotDb('empty')).db
  })

  it('joins any public topic, a visitor by their join key, and refuses every private one with Supabase’s message', async () => {
    const { join, sessions } = joining(db)
    expect(await join(visitor, { topic: 'lobby', joinKey: await joinKey(ticketKey, 'anonymous:v1') })).toEqual({ status: 200, body: { broadcast: { channel: 'sb:lobby', read: true, write: true }, presence: { channel: 'sb:lobby', read: true, write: true } } })
    const refused = await join(person('alice'), { topic: 'room', private: true })
    expect(refused.status).toBe(403)
    expect(refused.body.detail).toBe('Unauthorized: You do not have permissions to read from this Channel topic: room')
    expect(sessions.mock.calls).toEqual([
      ['add', { channel: 'sb:lobby', sessions: ['anonymous:v1'] }],
      ['remove', { channel: 'sb-private:room', sessions: ['session-alice'] }],
      ['remove', { channel: 'sb-presence:room', sessions: ['session-alice'] }],
    ])
  })

  it("refuses a visitor without their ticket's join key, and the secret key, which is no one", async () => {
    const { join } = joining(db)
    expect((await join(visitor, { topic: 'lobby' })).status).toBe(401)
    expect((await join(visitor, { topic: 'lobby', joinKey: 'anonymous:v1.forged' })).status).toBe(401)
    expect((await join({ role: 'app', claims: { role: 'service_role' } }, { topic: 'lobby' })).status).toBe(403)
  })
})

describe('the join of a private supabase-js topic', () => {
  let db: Db
  beforeAll(async () => {
    const pg = await openSnapshotDb('empty')
    await pg.exec(supabaseLike)
    db = pg.db
  })

  it('adds a reader to each part the policies on realtime.messages let them read, to receive only where they may not send, and refuses the rest', async () => {
    const { join, sessions } = joining(db)
    const both = (write: boolean) => ({ broadcast: { channel: 'sb-private:room', read: true, write }, presence: { channel: 'sb-presence:room', read: true, write } })
    expect(await join(person('alice'), { topic: 'room', private: true })).toEqual({ status: 200, body: both(true) })
    expect(await join(person('bob'), { topic: 'room', private: true })).toEqual({ status: 200, body: both(false) })
    expect(await join(person('dave'), { topic: 'room', private: true })).toEqual({
      status: 200,
      body: { broadcast: { channel: null, read: false, write: false }, presence: { channel: 'sb-presence:room', read: true, write: false } },
    })
    expect((await join(person('carol'), { topic: 'room', private: true })).status).toBe(403)
    expect(sessions.mock.calls).toEqual([
      ['add', { channel: 'sb-private:room', sessions: ['session-alice'] }],
      ['add', { channel: 'sb-presence:room', sessions: ['session-alice'] }],
      ['add', { channel: 'sb-private:room', sessions: ['session-bob'], send: false }],
      ['add', { channel: 'sb-presence:room', sessions: ['session-bob'], send: false }],
      ['remove', { channel: 'sb-private:room', sessions: ['session-dave'] }],
      ['add', { channel: 'sb-presence:room', sessions: ['session-dave'], send: false }],
      ['remove', { channel: 'sb-private:room', sessions: ['session-carol'] }],
      ['remove', { channel: 'sb-presence:room', sessions: ['session-carol'] }],
    ])
  })
})

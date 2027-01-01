import { readFile } from 'node:fs/promises'
import { describe, expect, it, vi } from 'vitest'
import { openPostgresDatabase, postgresTemplateReady } from '../../test-support/postgres-database'

const migration = new URL('../../packages/modules/modules/chat/migrations/001_chat.sql', import.meta.url)
const earlier = new Date('2026-03-16T12:00:00Z')
const recent = new Date('2026-03-16T12:01:00Z')
const later = new Date('2026-03-16T12:02:00Z')
const reply = `
  insert into public.messages (thread_id, author_id, body, sent_at, channel_id, organization_id, mentions)
  select id, $2, 'Reply', $3, channel_id, organization_id, '[]' from public.messages where id = $1
`

describe.skipIf(!(await postgresTemplateReady('empty')))('chat threads on Postgres', () => {
  it.each(['insert', 'delete'] as const)('keeps the reply count and last reply after overlapping writes (%s and insert)', async (operation) => {
    const database = await openPostgresDatabase('empty')
    await database.exec(await readFile(migration, 'utf8'))
    await database.exec(`
      insert into public.channels (organization_id, name, author_id) values ('main', 'General', 'writer');
      insert into public.messages (organization_id, channel_id, author_id, body, mentions)
      values ('main', 1, 'writer', 'First message', '[]');
    `)
    const pool = database.pool()
    if (operation === 'delete') {
      await pool.query(reply, [1, 'first-reader', earlier])
      await pool.query(reply, [1, 'second-reader', recent])
    }

    const first = await pool.connect()
    const second = await pool.connect()
    try {
      const { rows: [writer] } = await first.query<{ pid: number }>('select pg_backend_pid() as pid')
      const { rows: [waiting] } = await second.query<{ pid: number }>('select pg_backend_pid() as pid')
      await first.query('begin isolation level read committed')
      await second.query('begin isolation level read committed')
      await first.query(reply, [1, 'writer', operation === 'insert' ? earlier : later])
      const change = operation === 'insert'
        ? second.query(reply, [1, 'second-reader', later])
        : second.query('delete from public.messages where id = 3')
      // Wait until the second statement has tried to update the same thread while the first reply is uncommitted.
      const outcome = change.then(() => undefined, (error: unknown) => ({ error }))
      await vi.waitFor(async () => {
        const { rows: [lock] } = await pool.query<{ blockers: number[] }>('select pg_blocking_pids($1) as blockers', [waiting!.pid])
        expect(lock?.blockers).toContain(writer!.pid)
      }, { timeout: 5000 })
      await first.query('commit')
      const failure = await outcome
      if (failure) throw failure.error
      await second.query('commit')

      const { rows } = await pool.query('select reply_count, last_reply_at from public.messages where id = 1')
      expect(rows).toEqual([{ reply_count: 2, last_reply_at: later }])
    } finally {
      try {
        await first.query('rollback')
        await second.query('rollback')
      } finally {
        first.release()
        second.release()
      }
    }
  })
})

describe.skipIf(!(await postgresTemplateReady('empty')))('chat attachments on Postgres', () => {
  it('keeps a file on a message without text when two writers delete different files', async () => {
    const database = await openPostgresDatabase('empty')
    await database.exec(await readFile(migration, 'utf8'))
    await database.exec(`
      insert into public.channels (organization_id, name, author_id) values ('main', 'General', 'writer');
      insert into public.messages (organization_id, channel_id, author_id, mentions)
      values ('main', 1, 'writer', '[]');
      insert into public.attachments (organization_id, message_id, author_id, file)
      values ('main', 1, 'writer', '/files/a'), ('main', 1, 'writer', '/files/b');
    `)
    const pool = database.pool()
    const first = await pool.connect()
    const second = await pool.connect()
    try {
      const { rows: [writer] } = await first.query<{ pid: number }>('select pg_backend_pid() as pid')
      const { rows: [waiting] } = await second.query<{ pid: number }>('select pg_backend_pid() as pid')
      await first.query('begin isolation level read committed')
      await second.query('begin isolation level read committed')
      await first.query('delete from public.attachments where id = 1')
      await second.query('delete from public.attachments where id = 2')
      await first.query('set constraints all immediate')
      let completed = false
      const outcome = second.query('set constraints all immediate')
        .then(() => null, (error: unknown) => error)
        .finally(() => { completed = true })
      // Let the second check reach Postgres before the first deletion commits. Without the parent lock it can finish.
      await vi.waitFor(async () => {
        const { rows: [lock] } = await pool.query<{ blockers: number[] }>('select pg_blocking_pids($1) as blockers', [waiting!.pid])
        expect(completed || lock?.blockers.includes(writer!.pid)).toBe(true)
      }, { timeout: 5000 })
      await first.query('commit')
      const failure = await outcome
      if (failure === null) await second.query('commit')

      const { rows } = await pool.query('select id from public.attachments where message_id = 1 order by id')
      expect(rows).toEqual([{ id: 2 }])
      expect(failure).toMatchObject({ code: '23514', message: 'A message holds text, files or both' })
    } finally {
      try {
        await first.query('rollback')
        await second.query('rollback')
      } finally {
        first.release()
        second.release()
      }
    }
  })
})

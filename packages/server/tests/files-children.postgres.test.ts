import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { createAdmin } from '@protobase/server'
import { createFileCleanup, localFiles } from '@protobase/server/internal'
import { openPostgresDatabase, postgresTemplateReady } from '../../../test-support/postgres-database'
import { as, json, testAuthenticator } from '../../../test-support/server'
import { png } from '../src/files/testing/samples'

const letters = resource('letters').table('letters').fields({ id: f.integer().readOnly().dbDefault(), subject: f.text() }).primaryKey((r) => r.id)
const scans = resource('scans')
  .table('scans')
  .fields({ id: f.integer().readOnly().dbDefault(), letter_id: f.relation('letters').optional(), page: f.file() })
  .primaryKey((r) => r.id)
  .parent((r) => r.letter_id, 'read')

const day = 86_400_000

// What goes along with a deleted row is up to its foreign key, which a recording cannot decide.
describe.skipIf(!(await postgresTemplateReady('empty')))('the files of records that go with a deleted one', () => {
  let app: Awaited<ReturnType<typeof createAdmin>>
  let database: Awaited<ReturnType<typeof openPostgresDatabase>>
  let clean: (now: Date) => Promise<{ deleted: string[]; kept: string[] }>
  beforeAll(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'protobase-child-files-'))
    database = await openPostgresDatabase('empty')
    await database.exec(`create table letters (id integer generated always as identity primary key, subject text not null);
      create table scans (id integer generated always as identity primary key, letter_id integer references letters on delete cascade, page text not null);
      create index on scans (letter_id);`)
    const resources = [letters, scans]
    const files = { providers: { private: localFiles({ dir }) }, secret: 'files-test-secret' }
    const db = new Kysely<any>({ dialect: database.dialect })
    app = await createAdmin({ resources, db, authenticate: testAuthenticator, files })
    const cleanup = createFileCleanup({ resources, db, files })!
    clean = (now) => cleanup.run(now)
    return () => rm(dir, { recursive: true, force: true })
  })
  afterAll(() => database?.db.destroy())

  const call = async (address: string, init: RequestInit) => {
    const response = await app.request(`/api/v1${address}`, init)
    expect(response.ok, await response.clone().text()).toBe(true)
    return response.status === 204 ? undefined : response.json()
  }
  // A letter with one scan, and the file it holds
  const letter = async () => {
    const { id } = await call('/letters', json({ subject: 'Hello' }, as(1)))
    const { value } = await call('/scans:upload?field=page&name=page.png', { method: 'POST', headers: as(1), body: png })
    const { page } = await call('/scans', json({ letter_id: id, page: value }, as(1)))
    return { id, file: page.uri.split('?')[0] }
  }

  it('are deleted once they are due, in a single delete and in a batch', async () => {
    const [one, two, kept] = [await letter(), await letter(), await letter()]
    await call(`/letters/${one.id}`, { method: 'DELETE', headers: as(1) })
    await call(':batchWrite', json({ ops: [{ op: 'delete', resource: 'letters', key: String(two.id) }] }, as(1)))
    // Before the uploads' own entries are due, an hour later, so only the deletes' entries can have done it
    const { deleted } = await clean(new Date(Date.now() + 30 * 60_000 + day))
    expect(deleted.sort()).toEqual([one.file, two.file].sort())
    expect(deleted).not.toContain(kept.file)
  })

  it('stay where the foreign key leaves their record in place', async () => {
    await database.exec('alter table scans drop constraint scans_letter_id_fkey, add foreign key (letter_id) references letters on delete set null')
    const { id, file } = await letter()
    await call(`/letters/${id}`, { method: 'DELETE', headers: as(1) })
    expect((await clean(new Date(Date.now() + 2 * day))).kept).toContain(file)
  })
})

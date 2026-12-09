import { mkdir, readFile, rename as rename_, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkMigrations } from './check'
import { refuseInconsistent } from './consistency'
import { writeCustomMigration } from './custom'
import { authOf, cleanProjects, migrate, migrationsOf, newProject } from './project-fixture'
import { readMigrationFiles } from './migration-files'
import { readSnapshot, writeSnapshot } from './snapshot-file'

afterEach(cleanProjects)

const check = (dir: string, auth = authOf()) => checkMigrations(dir, migrationsOf(dir), auth, {})

const custom = (dir: string, name: string) => writeCustomMigration({ projectDir: dir, dir: migrationsOf(dir), name, recordConfig: false, auth: authOf(), protobaseVersion: '1.0.0', newId: () => `id-${name}` })

const renamed = authOf({ tables: { session: { name: 'sessions' } } })

// A file that states the framework's model: a rename of the auth store written by hand.
const rename = (dir: string, name: string) => writeCustomMigration({ projectDir: dir, dir: migrationsOf(dir), name, recordConfig: true, auth: renamed, protobaseVersion: '1.0.0', newId: () => `id-${name}` })

describe('protobase migration check', () => {
  it('finds nothing once the migrations make what the config needs', async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    expect(await check(dir)).toEqual([])
  })

  it('reports a config the migrations lack', async () => {
    const dir = await newProject()
    expect(await check(dir)).toEqual(['the config and this version of Protobase need auth store steps the migrations lack: run `protobase migration`'])
    await migrate(dir, authOf())
    expect(await check(dir, authOf({ tables: { session: { columns: { token: 'session_token' } } } }))).toEqual(['the auth store\'s modules.auth.session.columns.token is "token" in the snapshot and "session_token" now'])
  })

  it('reports two files that share a number, both stating the framework\'s model, as from two merged branches', async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    const first = await rename(dir, 'rename_sessions')
    await writeFile(path.join(migrationsOf(dir), '001_rename_other.sql'), await readFile(first, 'utf8'))
    expect(await check(dir, renamed)).toEqual(['001_rename_other.sql and 001_rename_sessions.sql share a number'])
  })

  it("says to move this branch's model-stating migration onto the other's snapshot even when no number is shared", async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    await rename(dir, 'rename_sessions')
    const theirs = (await readSnapshot(dir))!
    await writeCustomMigration({ projectDir: dir, dir: migrationsOf(dir), name: 'rename_accounts', recordConfig: true, auth: authOf({ tables: { session: { name: 'sessions' }, account: { name: 'accounts' } } }), protobaseVersion: '1.0.0', newId: () => 'id-accounts' })
    await writeSnapshot(dir, theirs)
    const files = await readMigrationFiles(migrationsOf(dir))
    expect(() => refuseInconsistent(theirs, files)).toThrow("copying the statements of a custom one out first. Run `protobase migration` again, with the config as it was before a custom one renamed what it renames; then put its statements in a new one that `protobase migration --custom <name> --record-config` writes with the config as it is now")
  })

  it('accepts files that share a number when none states the framework\'s model, as the app\'s own', async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    const orders = await custom(dir, 'orders')
    await writeFile(orders, (await readFile(orders, 'utf8')).replace('-- protobase:custom\n', '-- protobase:custom\n-- protobase:additive\n'))
    await writeFile(path.join(migrationsOf(dir), '001_photos.sql'), 'create table photos (id int);\n')
    expect(await check(dir)).toEqual([])
  })

  it('leaves hand-written files that shared a number before the snapshot', async () => {
    const dir = await newProject()
    await mkdir(migrationsOf(dir), { recursive: true })
    await writeFile(path.join(migrationsOf(dir), '001_orders.sql'), 'create table orders (id int);\n')
    await writeFile(path.join(migrationsOf(dir), '001_photos.sql'), 'create table photos (id int);\n')
    await migrate(dir, authOf())
    expect(await check(dir)).toEqual([])
  })

  it('reports a snapshot that ends at a file that is not the newest stating the framework\'s model', async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    await rename(dir, 'rename_sessions')
    const snapshot = (await readSnapshot(dir))!
    await rename(dir, 'rename_again')
    await writeSnapshot(dir, snapshot)
    expect(await check(dir, renamed)).toEqual(["protobase.snapshot.json ends at 001_rename_sessions.sql, which is not the newest migration that records the framework's schema, 002_rename_again.sql"])
  })

  it('leaves a snapshot that ends at no file, as `protobase migration` writes it, after a hand-written migration', async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    await rename(dir, 'rename_sessions')
    const organizations = authOf({ tables: { session: { name: 'sessions' } }, organizations: { enabled: true } }, true)
    await migrate(dir, organizations, () => 'organizations-id')
    expect((await readSnapshot(dir))!.endsAt).toEqual({ id: 'organizations-id', after: 'id-rename_sessions' })
    expect(await check(dir, organizations)).toEqual([])

    // A newer one after it, as from a merged branch.
    await rename(dir, 'rename_again')
    await writeSnapshot(dir, { ...(await readSnapshot(dir))!, endsAt: { id: 'organizations-id', after: 'id-rename_sessions' } })
    expect(await check(dir, organizations)).toContain("protobase.snapshot.json was written before 002_rename_again.sql, the newest migration that records the framework's schema")
  })

  it('leaves a snapshot whose files that record the framework\'s schema are all deleted, as those an earlier Protobase wrote', async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    await rename(dir, 'rename_sessions')
    expect((await readSnapshot(dir))!.endsAt.file).toBe('001_rename_sessions.sql')
    await rm(path.join(migrationsOf(dir), '001_rename_sessions.sql'))
    expect(await check(dir, renamed)).toEqual([])

    const organizations = authOf({ tables: { session: { name: 'sessions' } }, organizations: { enabled: true } }, true)
    await migrate(dir, organizations, () => 'organizations-id')
    await writeSnapshot(dir, { ...(await readSnapshot(dir))!, endsAt: { id: 'organizations-id', after: 'id-rename_sessions' } })
    expect(await check(dir, organizations)).toEqual([])
  })

  it('reports a model edited by hand', async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    const snapshot = (await readSnapshot(dir))!
    await writeSnapshot(dir, { ...snapshot, model: { auth: { ...snapshot.model.auth!, userMetadata: 'meta' } } })
    expect(await check(dir)).toContain("protobase.snapshot.json's model does not match its modelHash: it was edited or merged by hand")
  })

  it('needs a hand-written migration to say whether it breaks older code, and lints one marked additive', { timeout: 30_000 }, async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    const file = await custom(dir, 'orders')
    const text = await readFile(file, 'utf8')
    const marked = (mark: string, statements: string) => writeFile(file, `${text.replace('-- protobase:custom\n', `-- protobase:custom\n${mark}`)}${statements}`)
    await writeFile(file, `${text}drop table orders;\n`)
    expect(await check(dir)).toEqual(['001_orders.sql is written by hand and says neither `-- protobase:additive` nor `-- protobase:breaks-older-code`: put the one that holds among its `-- protobase:` lines'])
    await marked('-- protobase:breaks-older-code\n', 'drop table orders;\n')
    expect(await check(dir)).toEqual([])
    await marked('-- protobase:additive\n', 'drop table orders;\n')
    expect(await check(dir)).toEqual(['001_orders.sql is marked additive and drops table orders'])
    await marked('-- protobase:additive\n', 'create table orders (id int, code text);\ncreate unique index orders_code_uidx on orders (code);\n')
    expect(await check(dir)).toEqual([])
    await marked('-- protobase:additive\n-- protobase:breaks-older-code\n', 'create table orders (id int);\n')
    expect(await check(dir)).toEqual(['001_orders.sql is marked both additive and as breaking older code: keep the one that holds'])
    await marked('-- protobase:breaks-older-code\n', '-- protobase:contract id-orders\ndrop table orders;\n')
    expect(await check(dir)).toEqual(["001_orders.sql is written by hand and has `-- protobase:contract`, which only Protobase's own paths write: mark the file `-- protobase:breaks-older-code` instead"])
  })

  it('reports a file that states the framework\'s model in a project without a snapshot', async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    await rename(dir, 'rename_sessions')
    await rename_(path.join(dir, 'protobase.snapshot.json'), path.join(dir, 'old.json'))
    expect(await check(dir, renamed)).toContain("001_rename_sessions.sql records the framework's schema, and the project has no protobase.snapshot.json")
  })
})

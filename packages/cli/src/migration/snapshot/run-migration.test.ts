import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { neededModules } from '@protobase/server'
import { noInput, schemaModules } from '@protobase/server/internal'
import { recordMigration, type MigrationWritten } from './run-migration'
import { authOf, cleanProjects, counterIds, migrate, migrationsOf, newProject, olderProject, projectFiles } from './project-fixture'
import { readSnapshot } from './snapshot-file'

afterEach(cleanProjects)

// The schema modules' steps `protobase migration` recorded, as `migrate` applies them: those before the app's migrations, then those after.
const stepsText = ({ change }: MigrationWritten) => change && [...change.tables, ...change.objects].map(({ text }) => text).join('\n')

describe('protobase migration', () => {
  it('writes the auth store as the first numbered file, starting with its id, and the snapshot that ends at it', async () => {
    const dir = await newProject()
    const file = await migrate(dir, authOf())
    expect(path.relative(dir, file!)).toBe('db/migrations/001_auth.sql')
    const text = await readFile(file!, 'utf8')
    expect(text.split('\n').slice(0, 4)).toEqual([
      '-- protobase:id 00000000-0000-4000-8000-000000000001',
      '-- protobase:version 1.0.0',
      '-- protobase:steps auth=8 two_factor=1 passkeys=2 sign_in_policy=1 staff_sign_in=2',
      `-- protobase:model ${(await readSnapshot(dir))!.modelHash}`,
    ])
    expect(text).toContain('\n-- The auth schema changes this version of Protobase needs.\n')
    expect(await readSnapshot(dir)).toMatchObject({
      format: 1,
      protobaseVersion: '1.0.0',
      endsAt: { file: '001_auth.sql', id: '00000000-0000-4000-8000-000000000001' },
      decisions: { modules: { kept: [], archived: [] }, organizations: { everOn: false, defaultOrganization: null } },
    })
  })

  it('writes nothing, the snapshot included, when nothing differs', async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    const before = await projectFiles(dir)
    expect(await migrate(dir, authOf())).toBeUndefined()
    expect(await projectFiles(dir)).toEqual(before)
  })

  it('writes nothing for a project with sign-in off and no database', async () => {
    const dir = await newProject()
    expect(await migrate(dir, undefined)).toBeUndefined()
    expect(await projectFiles(dir)).toEqual({})
  })

  it('gives the same file and snapshot, byte for byte, for the same config, version and ids', async () => {
    const [one, two] = [await newProject(), await newProject()]
    await migrate(one, authOf({ generateUserId: 'uuid' }), counterIds())
    await migrate(two, authOf({ generateUserId: 'uuid' }), counterIds())
    expect(await projectFiles(one)).toEqual(await projectFiles(two))
  })

  it('writes the steps a newer Protobase ships that the files lack, as the next file', async () => {
    const dir = await olderProject(3)
    const file = await migrate(dir, authOf(), counterIds(), '1.1.0')
    expect(path.basename(file!)).toBe('002_auth.sql')
    const text = await readFile(file!, 'utf8')
    expect(text).toContain('-- auth 4 verification_pattern_index:')
    expect(text).toContain('-- auth 5 user_name_search:')
    expect(text).toContain('-- auth 6 drop_version_record:')
    expect(text).toContain('-- auth 7 token_revocations:')
    expect(text).not.toContain('-- auth 3 ')
    expect(text).not.toMatch(/create table[^(]*auth_migrations/)
    expect((await readSnapshot(dir))!.model.auth!.modules.auth!.lastStep).toBe(8)
  })

  it('records that organizations were on', async () => {
    const dir = await newProject()
    await migrate(dir, authOf({}, true))
    expect((await readSnapshot(dir))!.decisions.organizations.everOn).toBe(true)
  })

  it('refuses a name the store has that the config changed, pointing at a hand-written migration', async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    await expect(migrate(dir, authOf({ tables: { user: { columns: { role: 'app_role' } } } }))).rejects.toThrow(
      'the auth store\'s modules.auth.user.columns.role is "role" in the snapshot and "app_role" now. Write the change by hand with `protobase migration --custom <name> --record-config`.',
    )
  })

  it('refuses a project with auth migrations from before the snapshot', async () => {
    const dir = await newProject()
    await mkdir(migrationsOf(dir), { recursive: true })
    await writeFile(path.join(migrationsOf(dir), '001_auth.sql'), '-- The auth schema changes this version of Protobase needs, written by `protobase auth migration`.\n')
    await expect(migrate(dir, authOf())).rejects.toThrow('start it with `protobase migration baseline`, run against the database')
  })

  it("numbers after the project's own migrations", async () => {
    const dir = await newProject()
    await mkdir(migrationsOf(dir), { recursive: true })
    await writeFile(path.join(migrationsOf(dir), '007_orders.sql'), 'create table orders (id int);\n')
    expect(path.basename((await migrate(dir, authOf()))!)).toBe('008_auth.sql')
  })

  it("writes the auth store's steps as a file, and records the schema modules in the snapshot after it, the relay's trigger on its sessions table among them", async () => {
    const dir = await newProject()
    const modules = { jobs: noInput, relay: { names: { sessions: '"session"' }, resources: { members: {} } } }
    const written = await recordMigration({ projectDir: dir, dir: migrationsOf(dir), auth: authOf(), modules, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    expect(path.basename(written.authFile!)).toBe('001_auth.sql')
    expect(await readFile(written.authFile!, 'utf8')).not.toContain(schemaModules.relay.title)
    expect(stepsText(written)).toContain('create trigger relay_session_ended after delete on "session"')
    // The snapshot comes after the auth store's file, which `migrate` applies first.
    expect((await readSnapshot(dir))!.endsAt).toEqual({ id: '00000000-0000-4000-8000-000000000002', after: '00000000-0000-4000-8000-000000000001' })
  })

  it("leaves what the modules make on the app's tables for after its migrations, and what the rollups set from the records for once that commits", async () => {
    const dir = await newProject()
    const lines = resource('lines').table('lines').fields({ id: f.integer(), order_id: f.relation('orders') }).primaryKey((r) => r.id)
    const orders = resource('orders').table('orders').fields({ id: f.integer(), count: f.integer().rollup({ from: 'lines', via: 'order_id', fn: 'count' }) }).primaryKey((r) => r.id)
    const modules = neededModules({ models: [orders.toModel(), lines.toModel()], views: [], jobs: [], signIn: false })
    const { change, authFile, file } = await recordMigration({ projectDir: dir, dir: migrationsOf(dir), auth: undefined, modules, database: undefined, protobaseVersion: '1.0.0', newId: counterIds() })
    expect([authFile, file]).toEqual([undefined, undefined])
    expect(change!.tables.map(({ text }) => text).join('')).not.toContain('create trigger "orders_count_rollup"')
    expect(change!.objects.map(({ text }) => text).join('')).toContain('create trigger "orders_count_rollup"')
    expect(change!.after).toBe(
      `-- ${schemaModules.computed.title}.\n-- The function and trigger that keep a rollup of orders.count.\nupdate "public"."orders" as p set "count" = (select count(*) from "public"."lines" as c where c."order_id" = p."id") where true;\n`,
    )
  })

  it("records the user view of users.keyTable as external, and a snapshot's external user table stays untouched", async () => {
    const dir = await newProject()
    await migrate(dir, authOf({ users: { keyTable: { schema: 'public', table: 'people' } } }))
    expect((await readSnapshot(dir))!.decisions.external).toEqual(['auth.user'])
    expect((await readSnapshot(await olderProject(5)))!.decisions.external).toBeUndefined()

    const older = await olderProject(2)
    const snapshot = (await readSnapshot(older))!
    await writeFile(path.join(older, 'protobase.snapshot.json'), JSON.stringify({ ...snapshot, decisions: { ...snapshot.decisions, external: ['auth.user'] } }))
    const text = await readFile((await migrate(older, authOf()))!, 'utf8')
    expect(text).toContain('-- auth 3 user_indexes:')
    expect(text).not.toContain('on "auth"."user"')
  })
})


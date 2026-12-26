import { afterEach, describe, expect, it } from 'vitest'
import { authOf, cleanProjects, counterIds, migrationsOf, newProject, stepsText, testOrganizations } from './project-fixture'
import { recordMigration, type MigrationRun } from './run-migration'
import { readSnapshot } from './snapshot-file'
import { checkMigrations } from './check'

afterEach(cleanProjects)

const tokensOn = authOf({ personalAccessTokens: { prefix: 'app_' } })
// Tokens on, with organizations turned off after they were on: the config keeps their default organization.
const tokensOnAfterOrganizations = { ...tokensOn, organizations: testOrganizations }
const tokensOff = authOf()

const ids = counterIds()
const migrate = (projectDir: string, run: Partial<MigrationRun>) =>
  recordMigration({ projectDir, dir: migrationsOf(projectDir), auth: tokensOff, modules: {}, database: undefined, protobaseVersion: '1.0.0', newId: ids, ...run })

describe('turning a module off', () => {
  it('refuses without a choice, naming the module and the way through', async () => {
    const dir = await newProject()
    await migrate(dir, { auth: tokensOn })
    await expect(migrate(dir, {})).rejects.toThrow('personal_access_tokens is off in the config while protobase.snapshot.json has its tables. Run `protobase migration` in a terminal to choose what becomes of its tables, or pass `--off keep`, `--off archive` or `--off delete`.')
    expect(await checkMigrations(dir, migrationsOf(dir), tokensOff, {})).toEqual(['the config turns personal_access_tokens off, which the migrations lack: run `protobase migration`'])
  })

  it('keeps its tables at its step with --off keep, in steps that drop nothing', async () => {
    const dir = await newProject()
    await migrate(dir, { auth: tokensOn })
    const text = stepsText(await migrate(dir, { off: 'keep' }))!
    expect(text).toContain('-- personal_access_tokens off: its tables and rows are kept as they are.')
    expect(text).not.toMatch(/\bdrop (table|column)/)
    const snapshot = (await readSnapshot(dir))!
    expect(snapshot.decisions.modules.kept).toMatchObject([{ module: 'personal_access_tokens', step: 2, tables: { personal_access_token: { name: 'personal_access_token' } } }])
    expect(snapshot.model.auth!.modules.personal_access_tokens).toBeUndefined()
    expect((await migrate(dir, {})).change).toBeUndefined()
    expect(await checkMigrations(dir, migrationsOf(dir), tokensOff, {})).toEqual([])
  })

  it("takes away not null from the columns it adds to the tables of the modules still on, but a token's organization", async () => {
    const dir = await newProject()
    const organizations = authOf({ organizations: { enabled: true }, personalAccessTokens: { prefix: 'app_' } }, true)
    await migrate(dir, { auth: organizations })
    const text = stepsText(await migrate(dir, { auth: tokensOnAfterOrganizations, off: 'keep' }))!
    expect(text).toContain('alter table "auth"."user" alter column "last_organization_id" drop not null;')
    expect(text).toContain('alter table "auth"."session" alter column "active_organization_id" drop not null;')
    expect(text).not.toContain('alter table "auth"."personal_access_token" alter column')
  })

  it('relaxes only the tables there before the migration, not one of a module turned on with it', async () => {
    const dir = await newProject()
    await migrate(dir, { auth: authOf({ organizations: { enabled: true } }, true) })
    const text = stepsText(await migrate(dir, { auth: tokensOnAfterOrganizations, off: 'keep' }))!
    expect(text).toContain('alter table "auth"."session" alter column "active_organization_id" drop not null;')
    // The permissions step removes its temporary default. No existing constraint may be relaxed here.
    expect(text.match(/alter table "auth"\."personal_access_token" alter column [^;$]+/g)).toEqual([
      'alter table "auth"."personal_access_token" alter column "permissions" drop default',
    ])
    expect(text).toContain('-- personal_access_tokens 1 ')
    expect(text).toContain('-- personal_access_tokens 2 token_permissions')
  })

  it('asks on a terminal, keep the default', async () => {
    const dir = await newProject()
    await migrate(dir, { auth: tokensOn })
    const asked: string[] = []
    await migrate(dir, { chooseOff: async (modules) => (asked.push(modules.map(({ module }) => module).join()), 'keep') })
    expect(asked).toEqual(['personal_access_tokens'])
  })

  it('keeps its tables with archive or delete as with keep, and records the choice, the change and the columns it retires for the sign-off', async () => {
    for (const choice of ['archive', 'delete'] as const) {
      const dir = await newProject()
      await migrate(dir, { auth: authOf({ organizations: { enabled: true } }, true) })
      const written = await migrate(dir, { auth: { ...authOf(), organizations: testOrganizations }, off: choice })
      const text = stepsText(written)!
      expect(text).toContain('alter table "auth"."session" alter column "active_organization_id" drop not null;')
      expect(text).not.toMatch(/\bdrop (table|column)|set schema|protobase:contract/)
      const id = written.change!.next.endsAt.id
      const [kept] = (await readSnapshot(dir))!.decisions.modules.kept
      expect(kept).toMatchObject({ module: 'organizations', off: { choice, file: id } })
      expect(kept!.off!.columns).toContainEqual({ table: 'session', column: 'active_organization_id' })
      expect(kept!.off!.columns).toContainEqual({ table: 'user', column: 'last_organization_id' })
    }
  })
})

describe('turning a kept module on again', () => {
  it('writes the rest of its steps after the one it was kept at, behind the check of its kept rows', async () => {
    const dir = await newProject()
    await migrate(dir, { auth: tokensOn })
    await migrate(dir, { off: 'keep' })
    const text = stepsText(await migrate(dir, { auth: tokensOn }))!
    expect(text).toContain('-- personal_access_tokens on again: its kept tables must be empty, or the migration applied with `protobase migrate --force`.')
    expect(text).toContain(`if coalesce(current_setting('protobase.force', true), '') <> 'true' then`)
    expect(text).toContain(`select 'personal_access_token' as name, (select count(*) from "auth"."personal_access_token") as rows`)
    expect(text).not.toContain('-- personal_access_tokens 1 ')
    const snapshot = (await readSnapshot(dir))!
    expect(snapshot.decisions.modules.kept).toEqual([])
    expect(snapshot.model.auth!.modules.personal_access_tokens!.lastStep).toBe(2)
    expect(await checkMigrations(dir, migrationsOf(dir), tokensOn, {})).toEqual([])
  })

  it('refuses a name the config changed while it was kept, as its tables keep theirs', async () => {
    const dir = await newProject()
    await migrate(dir, { auth: tokensOn })
    await migrate(dir, { off: 'keep' })
    expect((await readSnapshot(dir))!.decisions.modules.kept[0]!.tables.personal_access_token!.columns.token_hash).toBe('token_hash')
    const renamed = authOf({ personalAccessTokens: { prefix: 'app_' }, tables: { personal_access_token: { columns: { token_hash: 'digest' } } } })
    await expect(migrate(dir, { auth: renamed })).rejects.toThrow('the auth store\'s modules.personal_access_tokens.personal_access_token.columns.token_hash is "token_hash" in the snapshot and "digest" now')
  })

  it('writes again what the modules on add to its tables, which their guard skips where the database has it', async () => {
    const dir = await newProject()
    const both = authOf({ organizations: { enabled: true }, personalAccessTokens: { prefix: 'app_' } }, true)
    await migrate(dir, { auth: both })
    await migrate(dir, { auth: authOf({ organizations: { enabled: true } }, true), off: 'keep' })
    const text = stepsText(await migrate(dir, { auth: both }))!
    expect(text).toContain('-- organizations 1 organizations, on the tables of personal_access_tokens:')
    expect(text).toContain(`if not exists (select from "auth"."auth_steps" where "module" = 'organizations' and "step" = 1 and "target" = 'personal_access_tokens') then`)
  })
})

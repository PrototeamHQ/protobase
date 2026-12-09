import { afterEach, describe, expect, it } from 'vitest'
import { noInput } from '@protobase/server/internal'
import { refuseSnapshotBehind } from '../framework/framework-steps'
import { authDifference, redescribedSql } from './auth-difference'
import { checkMigrations } from './check'
import { authOf, cleanProjects, counterIds, migrationsOf, newProject, stepsText, testOrganizations } from './project-fixture'
import { recordMigration, type MigrationRun } from './run-migration'
import { readSnapshot, writeSnapshot } from './snapshot-file'

afterEach(cleanProjects)

const tokensOn = authOf({ personalAccessTokens: { prefix: 'app_' } })
const organizationsOn = authOf({ organizations: { enabled: true }, personalAccessTokens: { prefix: 'app_' } }, true)

const ids = counterIds()
const migrate = (projectDir: string, run: Partial<MigrationRun>) =>
  recordMigration({ projectDir, dir: migrationsOf(projectDir), auth: tokensOn, modules: {}, database: undefined, protobaseVersion: '1.0.0', newId: ids, off: 'keep', ...run })

// Whether migration SQL fills rows: an update anywhere in a statement, once the functions and triggers it makes are
// left out, as their bodies and events name updates they only follow.
const routines = [/create (?:or replace )?function[\s\S]*?\$\$[\s\S]*?\$\$/g, /create (?:constraint )?trigger[^;]*/g]
const fillsRows = (text: string) => routines.reduce((rest, routine) => rest.replace(routine, ''), text).includes('update ')

describe('the default organization', () => {
  it('is required to turn organizations on, and the role of the users there already with it', async () => {
    const dir = await newProject()
    await migrate(dir, {})
    await expect(migrate(dir, { auth: { ...organizationsOn, organizations: undefined } })).rejects.toThrow('organizations.default is not set, and organizations turn on')
    const roleless = { ...organizationsOn, organizations: { ...testOrganizations, existingUsersRole: undefined } }
    await expect(migrate(dir, { auth: roleless })).rejects.toThrow('organizations.existingUsersRole is not set, and organizations turn on')
    expect(await checkMigrations(dir, migrationsOf(dir), roleless, {})).toEqual(['organizations.existingUsersRole is not set, and organizations turn on: name the app role every user there already holds in the default organization'])
  })

  it('turning organizations on, is recorded in the snapshot, and the tokens are filled once its transaction commits', async () => {
    const dir = await newProject()
    await migrate(dir, {})
    const written = await migrate(dir, { auth: organizationsOn })
    expect(stepsText(written)).toContain('-- organizations 3 default_organization:')
    const after = written.change!.after!
    expect(after).toMatch(/^-- organizations 3 default_organization, on the tables of personal_access_tokens: .*\ndo \$fill\$/)
    expect(after).toContain('create index concurrently if not exists "personal_access_token_organization_id_user_id_idx"')
    expect((await readSnapshot(dir))!.decisions.organizations).toEqual({ everOn: true, defaultOrganization: testOrganizations.default })
  })

  it('given another name once organizations are on, changes nothing: the snapshot keeps the default its rows were written with, through any later change', async () => {
    const dir = await newProject()
    await migrate(dir, { auth: organizationsOn })
    const renamed = { ...organizationsOn, organizations: { ...testOrganizations, default: { ...testOrganizations.default, name: 'Head office' } } }
    const before = (await readSnapshot(dir))!
    expect(() => refuseSnapshotBehind({ snapshot: before, auth: renamed, modules: {} }, '1.0.0')).not.toThrow()
    expect((await migrate(dir, { auth: renamed })).change).toBeUndefined()
    expect((await readSnapshot(dir))!.decisions.organizations.defaultOrganization).toEqual(testOrganizations.default)
    expect((await migrate(dir, { auth: renamed, modules: { jobs: noInput } })).change).toBeDefined()
    expect((await readSnapshot(dir))!.decisions.organizations.defaultOrganization).toEqual(testOrganizations.default)
  })

  it('is not required while organizations stay on, as for a config written for a Protobase before 0.130, which had none', async () => {
    const dir = await newProject()
    await migrate(dir, { auth: organizationsOn })
    const noDefault = { ...organizationsOn, organizations: undefined }
    expect(await checkMigrations(dir, migrationsOf(dir), noDefault, {})).toEqual([])
    expect((await migrate(dir, { auth: noDefault })).change).toBeUndefined()
  })

  it('named after organizations were on without one, is made once, without members or a fill, on or off', async () => {
    for (const named of [organizationsOn, { ...tokensOn, organizations: testOrganizations }]) {
      const dir = await newProject()
      await migrate(dir, { auth: organizationsOn })
      // The snapshot as an upgrade without a default organization leaves it.
      const before = (await readSnapshot(dir))!
      await writeSnapshot(dir, { ...before, decisions: { ...before.decisions, organizations: { everOn: true, defaultOrganization: null } } })
      const written = await migrate(dir, { auth: named })
      expect(stepsText(written)).toContain('-- The default organization, which organizations were on without: made where the store lacks it.')
      expect(stepsText(written)).toContain('insert into "auth"."organization"')
      expect(stepsText(written)).not.toContain('insert into "auth"."member"')
      expect(stepsText(written)).not.toContain('update "auth"."personal_access_token"')
      expect((await readSnapshot(dir))!.decisions.organizations.defaultOrganization).toEqual(testOrganizations.default)
      expect((await migrate(dir, { auth: named })).change).toBeUndefined()
    }
  })

  it('stays required once organizations were on, though they are off, without asking the role again', async () => {
    const dir = await newProject()
    await migrate(dir, { auth: organizationsOn })
    await expect(migrate(dir, {})).rejects.toThrow('organizations.default is not set, and organizations were on')
    const written = await migrate(dir, { auth: { ...tokensOn, organizations: { ...testOrganizations, existingUsersRole: undefined } } })
    expect(stepsText(written)).toContain('-- organizations off: its tables and rows are kept')
    expect(written.change!.after).toBeUndefined()
  })

  it("turning organizations on again fills nothing, and keeps a token's organization required while they were off", async () => {
    const dir = await newProject()
    await migrate(dir, { auth: organizationsOn })
    const off = await migrate(dir, { auth: { ...tokensOn, organizations: testOrganizations } })
    expect(stepsText(off)).not.toContain('"personal_access_token" alter column')
    const on = await migrate(dir, { auth: organizationsOn, force: true })
    // No statement that fills rows, whatever it starts with.
    expect(fillsRows(stepsText(on)!)).toBe(false)
    expect(stepsText(on)).not.toContain('insert into "auth"."organization"')
    expect(on.change!.after).toEqual(expect.any(String))
    expect(fillsRows(on.change!.after!)).toBe(false)
  })

  it('takes an update anywhere in a statement for one that fills rows, but not in a function or trigger it makes', () => {
    expect(fillsRows('select 1; update "auth"."member" set role = \'member\';')).toBe(true)
    expect(fillsRows('with chosen as (select 1) update "auth"."member" set role = \'member\';')).toBe(true)
    expect(fillsRows('create trigger "t" after update on "auth"."member" for each statement execute function "f"();')).toBe(false)
    expect(fillsRows('create or replace function "f"() returns trigger language plpgsql as $$ begin update "auth"."x" set a = 1; end $$;')).toBe(false)
  })
})

describe('a store this version describes otherwise', () => {
  it('is recorded anew in a migration that changes nothing, as the tokens once of the whole app', async () => {
    const dir = await newProject()
    await migrate(dir, {})
    const snapshot = (await readSnapshot(dir))!
    const token = snapshot.model.auth!.modules.personal_access_tokens!.tables.personal_access_token!
    token.scope = 'global'
    expect(authDifference(snapshot, tokensOn).migration?.sql).toBe(redescribedSql)
  })
})

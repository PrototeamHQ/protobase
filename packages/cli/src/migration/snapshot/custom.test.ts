import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { statesModel } from '../record/record-block'
import { checkMigrations } from './check'
import { writeCustomMigration } from './custom'
import { authOf, cleanProjects, migrate, migrationsOf, newProject } from './project-fixture'
import { modelFiles, readMigrationFiles } from './migration-files'
import { readSnapshot } from './snapshot-file'

afterEach(cleanProjects)

const renamed = authOf({ tables: { session: { name: 'sessions' } } })

const custom = (dir: string, recordConfig: boolean) =>
  writeCustomMigration({ projectDir: dir, dir: migrationsOf(dir), name: 'rename_sessions', recordConfig, auth: renamed, protobaseVersion: '1.0.0', newId: () => 'custom-id' })

describe('protobase migration --custom', () => {
  it('writes an empty numbered file marked hand-written and not additive, whose row inherits the model, and leaves the snapshot alone', async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    const before = await readSnapshot(dir)
    const file = await custom(dir, false)
    expect(path.basename(file)).toBe('001_rename_sessions.sql')
    const text = await readFile(file, 'utf8')
    expect(text).toMatch(/^-- protobase:id custom-id\n/)
    expect(text).toContain('\n-- protobase:custom\n')
    expect(text).not.toContain('\n-- protobase:additive\n')
    // The framework's tables come before it only while no pending migration that states the model follows it.
    expect(text).toContain("after the framework's tables and functions, which it can use, unless a pending migration that states the framework's model")
    expect(statesModel(text)).toBe(false)
    expect(await readSnapshot(dir)).toEqual(before)
    expect(await checkMigrations(dir, migrationsOf(dir), renamed, {})).toEqual([
      'the auth store\'s modules.auth.session.name is "session" in the snapshot and "sessions" now',
      'the auth store\'s modules.auth.session.indexes.session_user_id_idx is "session_user_id_idx" in the snapshot and "sessions_user_id_idx" now',
      'the auth store\'s modules.auth.session.indexes.session_sign_in_sid_idx is "session_sign_in_sid_idx" in the snapshot and "sessions_sign_in_sid_idx" now',
      '001_rename_sessions.sql is written by hand and says neither `-- protobase:additive` nor `-- protobase:breaks-older-code`: put the one that holds among its `-- protobase:` lines',
    ])
  })

  it("records the config's names with --record-config, so the migrations match it, in a file that breaks older code", async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    const text = await readFile(await custom(dir, true), 'utf8')
    expect(text).toContain('\n-- protobase:custom\n-- protobase:breaks-older-code\n')
    expect(statesModel(text)).toBe(true)
    expect((await readSnapshot(dir))!).toMatchObject({ endsAt: { file: '001_rename_sessions.sql', id: 'custom-id' }, model: { auth: { modules: { auth: { tables: { session: { name: 'sessions' } } } } } } })
    expect(await checkMigrations(dir, migrationsOf(dir), renamed, {})).toEqual([])
  })

  it('takes a file for one that states the model by its record block alone, whatever its statements say', async () => {
    const dir = await newProject()
    await migrate(dir, authOf())
    const file = await custom(dir, true)
    const inherits = "-- coalesce((select model from migrations.history order by applied_at desc limit 1), '{}'::jsonb)\n"
    await writeFile(file, (await readFile(file, 'utf8')).replace('\n-- protobase:record ', `\n${inherits}-- protobase:record `))
    expect((await readFile(file, 'utf8')).includes(inherits)).toBe(true)
    expect(modelFiles(await readMigrationFiles(migrationsOf(dir))).map(({ file: name }) => name)).toEqual(['001_rename_sessions.sql'])
  })
})

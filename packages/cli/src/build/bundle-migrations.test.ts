import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkedBundleMigrations, copyMigrations } from './bundle-migrations'

describe('copyMigrations', () => {
  let dir: string

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("copies the project's db/migrations/*.sql only and names the bundle's folder", async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-migrations-'))
    const migrations = path.join(dir, 'project/db/migrations')
    await mkdir(path.join(migrations, 'drafts'), { recursive: true })
    await writeFile(path.join(migrations, '001_things.sql'), 'create table things ();\n')
    await writeFile(path.join(migrations, '002_auth.sql'), 'create schema auth;\n')
    await writeFile(path.join(migrations, 'README.md'), 'notes\n')
    await writeFile(path.join(migrations, 'drafts/003_draft.sql'), 'select 1;\n')
    const outDir = path.join(dir, 'dist')

    expect(await copyMigrations({ projectDir: path.join(dir, 'project'), outDir })).toBe('migrations')
    expect((await readdir(path.join(outDir, 'migrations'))).sort()).toEqual(['001_things.sql', '002_auth.sql'])
    expect(await readFile(path.join(outDir, 'migrations/001_things.sql'), 'utf8')).toBe('create table things ();\n')
  })

  it("carries the project's protobase.snapshot.json beside them, which records the framework's steps, with or without a migration", async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-migrations-'))
    await writeFile(path.join(dir, 'protobase.snapshot.json'), '{"format":1}\n')
    const outDir = path.join(dir, 'dist')

    expect(await copyMigrations({ projectDir: dir, outDir })).toBe('migrations')
    expect(await readdir(path.join(outDir, 'migrations'))).toEqual(['protobase.snapshot.json'])
    expect(await readFile(path.join(outDir, 'migrations/protobase.snapshot.json'), 'utf8')).toBe('{"format":1}\n')
  })

  it('copies nothing for a project without db/migrations or a snapshot', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-migrations-'))
    expect(await copyMigrations({ projectDir: dir, outDir: path.join(dir, 'dist') })).toBeUndefined()
    expect(await readdir(dir)).toEqual([])
  })

  it('discards a failed first copy and preserves a previously built migration folder on failure', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'protobase-migrations-'))
    const source = path.join(dir, 'db/migrations')
    const outDir = path.join(dir, 'dist')
    const target = path.join(outDir, 'migrations')
    const name = '001_things.sql'
    const current = 'select 1;\n'
    const changed = 'select 2;\n'
    const failure = new Error('Invalid module migration')
    await mkdir(source, { recursive: true })
    await writeFile(path.join(source, name), current)

    await expect(checkedBundleMigrations({ projectDir: dir, outDir, replace: false }, async (copied) => {
      expect(await readFile(path.join(copied, name), 'utf8')).toBe(current)
      throw failure
    })).rejects.toBe(failure)
    expect(await readdir(dir)).toEqual(['db'])
    await expect(checkedBundleMigrations({ projectDir: dir, outDir, replace: false }, async () => {})).resolves.toBe('migrations')

    await writeFile(path.join(source, name), changed)
    await expect(checkedBundleMigrations({ projectDir: dir, outDir, replace: true }, async (copied) => {
      expect(await readFile(path.join(copied, name), 'utf8')).toBe(changed)
      throw failure
    })).rejects.toBe(failure)
    expect(await readdir(outDir)).toEqual(['migrations'])
    expect(await readFile(path.join(target, name), 'utf8')).toBe(current)
  })
})

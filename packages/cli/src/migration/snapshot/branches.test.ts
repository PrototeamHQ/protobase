import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { checkMigrations } from './check'
import { readSnapshot } from './snapshot-file'
import { writeCustomMigration } from './custom'
import { authOf, cleanProjects, counterIds, migrate, migrationsOf, olderProject } from './project-fixture'

afterEach(cleanProjects)

const git = (dir: string, ...args: string[]) => spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' })

const commit = (dir: string, message: string) => {
  git(dir, 'add', '-A')
  expect(git(dir, 'commit', '-q', '-m', message).status).toBe(0)
}

describe('two branches', () => {
  it('merge cleanly when one adds a migration of its own and the other upgrades Protobase, which writes no migration', { timeout: 30_000 }, async () => {
    const dir = await olderProject(3)
    git(dir, 'init', '-q', '-b', 'main')
    commit(dir, 'base')

    git(dir, 'checkout', '-q', '-b', 'orders')
    const orders = await writeCustomMigration({ projectDir: dir, dir: migrationsOf(dir), name: 'orders', recordConfig: false, auth: authOf(), protobaseVersion: '1.0.0', newId: () => 'orders-id' })
    await writeFile(orders, (await readFile(orders, 'utf8')).replace('-- protobase:custom\n', '-- protobase:custom\n-- protobase:breaks-older-code\n'))
    commit(dir, 'orders')
    git(dir, 'checkout', '-q', 'main')
    git(dir, 'checkout', '-q', '-b', 'upgrade')
    await migrate(dir, authOf(), counterIds(), '1.1.0')
    commit(dir, 'upgrade')

    expect(git(dir, 'merge', '-q', 'orders').status).toBe(0)
    expect(await readdir(migrationsOf(dir))).toEqual(['001_orders.sql'])
    expect(await checkMigrations(dir, migrationsOf(dir), authOf(), {})).toEqual([])
  })

  it('that each change the framework conflict on the snapshot alone, and running migration again on the second resolves it', { timeout: 30_000 }, async () => {
    const dir = await olderProject(3)
    git(dir, 'init', '-q', '-b', 'main')
    commit(dir, 'base')

    // One branch turns organizations on; the other upgrades Protobase, whose newer auth steps it records.
    const organizations = authOf({ organizations: { enabled: true } }, true)
    git(dir, 'checkout', '-q', '-b', 'organizations')
    await migrate(dir, organizations, counterIds(), '1.0.0')
    commit(dir, 'organizations')
    git(dir, 'checkout', '-q', 'main')
    git(dir, 'checkout', '-q', '-b', 'upgrade')
    await migrate(dir, authOf(), counterIds(), '1.1.0')
    commit(dir, 'upgrade')

    const merge = git(dir, 'merge', 'organizations')
    expect(merge.status).not.toBe(0)
    expect(merge.stdout).toContain('CONFLICT (content): Merge conflict in protobase.snapshot.json')
    await expect(migrate(dir, organizations, counterIds(), '1.1.0')).rejects.toThrow('protobase.snapshot.json has a merge conflict')

    git(dir, 'checkout', 'organizations', '--', 'protobase.snapshot.json')
    await migrate(dir, organizations, counterIds(), '1.1.0')
    expect(existsSync(migrationsOf(dir))).toBe(false)
    expect((await readSnapshot(dir))!).toMatchObject({ model: { auth: { modules: { auth: { lastStep: 10 }, organizations: {} } } }, decisions: { organizations: { everOn: true } } })
    expect(await checkMigrations(dir, migrationsOf(dir), organizations, {})).toEqual([])
  })
})

import { spawnSync } from 'node:child_process'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { checkMigrations } from './check'
import { writeCustomMigration } from './custom'
import { authOf, cleanProjects, counterIds, migrate, migrationsOf, olderProject } from './project-fixture'

afterEach(cleanProjects)

const git = (dir: string, ...args: string[]) => spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' })

const commit = (dir: string, message: string) => {
  git(dir, 'add', '-A')
  expect(git(dir, 'commit', '-q', '-m', message).status).toBe(0)
}

describe('two branches', () => {
  it('merge cleanly when one adds a migration of its own, which leaves the snapshot alone, and the other upgrades Protobase', { timeout: 30_000 }, async () => {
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
    // A hand-written migration may share its number with one that records the framework's schema.
    expect((await readdir(migrationsOf(dir))).sort()).toEqual(['001_auth.sql', '002_auth.sql', '002_orders.sql'])
    expect(await checkMigrations(dir, migrationsOf(dir), authOf(), {})).toEqual([])
  })
})

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isProcessAlive, join, leave, lockProjectPostgres, projectPostgresUsers, setStartedByCommand } from './project-postgres-users'

// The id of a process that has ended.
const endedPid = () => spawnSync(process.execPath, ['-e', '']).pid

describe("the project's PostgreSQL users", () => {
  let dir: string
  beforeEach(() => (dir = mkdtempSync(path.join(tmpdir(), 'protobase-postgres-users-'))))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('tells a running process from one that ended', () => {
    expect(isProcessAlive(process.pid)).toBe(true)
    expect(isProcessAlive(endedPid())).toBe(false)
  })

  it('holds the lock for one command at a time, and takes over one its holder left behind', () => {
    const unlock = lockProjectPostgres(dir)
    expect(() => lockProjectPostgres(dir, 100)).toThrow('another protobase command holds')
    unlock()
    lockProjectPostgres(dir)()
    writeFileSync(path.join(dir, 'lock'), String(endedPid()))
    const unlockAfter = lockProjectPostgres(dir, 100)
    unlockAfter()
    expect(existsSync(path.join(dir, 'lock'))).toBe(false)
  })

  it('stops a server a command started once its last command leaves, dropping those that ended', () => {
    setStartedByCommand(dir, true)
    const first = join(dir)
    const second = join(dir)
    writeFileSync(path.join(dir, 'users', `${endedPid()}-0000`), '')
    expect(projectPostgresUsers(dir)).toHaveLength(2)
    expect(leave(dir, first)).toBe(false)
    expect(leave(dir, second)).toBe(true)
    expect(readdirSync(path.join(dir, 'users'))).toEqual([])
  })

  it('leaves a server started outside its commands running', () => {
    setStartedByCommand(dir, false)
    expect(leave(dir, join(dir))).toBe(false)
  })
})

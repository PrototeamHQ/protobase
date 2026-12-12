import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { join, leave, projectPostgresUsers, setStartedByCommand } from './project-postgres-users'

// The id of a process that has ended.
const endedPid = () => spawnSync(process.execPath, ['-e', '']).pid

describe("the project's PostgreSQL users", () => {
  let dir: string
  beforeEach(() => (dir = mkdtempSync(path.join(tmpdir(), 'protobase-postgres-users-'))))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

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

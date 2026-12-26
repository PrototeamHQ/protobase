import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isProcessAlive, lockFile } from './lock-file'

// The id of a process that has ended.
const endedPid = () => spawnSync(process.execPath, ['-e', '']).pid

const contender = path.join(__dirname, 'lock-file.contender.ts')
const contend = (file: string, log: string, rounds: number, start: string) =>
  new Promise<number | null>((resolve) => {
    const args = process.versions.bun ? [contender] : ['--import', 'tsx', contender]
    spawn(process.execPath, [...args, file, log, String(rounds), start], { stdio: 'inherit' }).once('exit', resolve)
  })

describe('lockFile', () => {
  let dir: string
  let lock: string
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'protobase-lock-file-'))
    lock = path.join(dir, 'lock')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('tells a running process from one that ended', () => {
    expect(isProcessAlive(process.pid)).toBe(true)
    expect(isProcessAlive(endedPid())).toBe(false)
  })

  it('is held by one at a time, and given back', () => {
    const unlock = lockFile(lock, 100, 'busy')
    expect(() => lockFile(lock, 100, 'busy')).toThrow('busy')
    unlock()
    lockFile(lock, 100, 'busy')()
    expect(readdirSync(lock)).toEqual([])
  })

  it('publishes the shared directory and its tickets with permissions for other accounts', () => {
    const unlock = lockFile(lock, 100, 'busy', { shared: true })
    try {
      const [ticket] = readdirSync(lock)
      expect(ticket).toMatch(/\.ticket$/)
      if (process.platform !== 'win32') {
        expect(statSync(lock).mode & 0o7777).toBe(0o1777)
        expect(statSync(path.join(lock, ticket!)).mode & 0o777).toBe(0o644)
      }
    } finally {
      unlock()
    }
    expect(readdirSync(lock)).toEqual([])
  })

  it('waits for a running contender still choosing its ticket, however long it pauses', () => {
    mkdirSync(lock)
    writeFileSync(path.join(lock, `${process.pid}-paused.choosing`), '')
    expect(() => lockFile(lock, 200, 'busy')).toThrow('busy')
    expect(readdirSync(lock)).toEqual([`${process.pid}-paused.choosing`])
  })

  it('passes over the files of contenders that ended, wherever they ended', () => {
    mkdirSync(lock)
    const ended = endedPid()
    for (const name of [`${ended}-holder.ticket`, `${ended}-choosing.choosing`, `${ended}-writing.draft`]) writeFileSync(path.join(lock, name), '1')
    const unlock = lockFile(lock, 100, 'busy')
    expect(readdirSync(lock)).toEqual([expect.stringMatching(new RegExp(`^${process.pid}-[0-9a-f]+\\.ticket$`))])
    unlock()
    expect(readdirSync(lock)).toEqual([])
  })

  it('lets processes that start together, after a holder that ended, in one at a time', { timeout: 60_000 }, async () => {
    mkdirSync(lock)
    writeFileSync(path.join(lock, `${endedPid()}-holder.ticket`), '1')
    const log = path.join(dir, 'log')
    const start = path.join(dir, 'start')
    writeFileSync(log, '')
    const contenders = Promise.all(Array.from({ length: 6 }, () => contend(lock, log, 5, start)))
    for (const deadline = Date.now() + 30_000; readFileSync(log, 'utf8').split('ready').length < 7 && Date.now() < deadline; ) await new Promise((resolve) => setTimeout(resolve, 20))
    writeFileSync(start, '')
    expect(await contenders).toEqual([0, 0, 0, 0, 0, 0])
    const lines = readFileSync(log, 'utf8').trim().split('\n').filter((line) => !line.startsWith('ready'))
    expect(lines).toHaveLength(60)
    for (let line = 0; line < lines.length; line += 2) {
      const pid = lines[line]!.split(' ')[1]
      expect([lines[line], lines[line + 1]]).toEqual([`in ${pid}`, `out ${pid}`])
    }
  })
})

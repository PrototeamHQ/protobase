import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  let file: string
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'protobase-lock-file-'))
    file = path.join(dir, 'lock')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('tells a running process from one that ended', () => {
    expect(isProcessAlive(process.pid)).toBe(true)
    expect(isProcessAlive(endedPid())).toBe(false)
  })

  it('is held by one at a time, and given back', () => {
    const unlock = lockFile(file, 100, 'busy')
    expect(() => lockFile(file, 100, 'busy')).toThrow('busy')
    unlock()
    lockFile(file, 100, 'busy')()
    expect(readdirSync(dir)).toEqual([])
  })

  it('takes over a lock whose holder ended', () => {
    writeFileSync(file, `${endedPid()} ended`)
    const unlock = lockFile(file, 100, 'busy')
    expect(readFileSync(file, 'utf8')).toMatch(new RegExp(`^${process.pid} `))
    unlock()
    expect(existsSync(file)).toBe(false)
  })

  it('lets processes that find the same ended holder in one at a time', { timeout: 60_000 }, async () => {
    writeFileSync(file, `${endedPid()} ended`)
    const log = path.join(dir, 'log')
    const start = path.join(dir, 'start')
    writeFileSync(log, '')
    const contenders = Promise.all(Array.from({ length: 6 }, () => contend(file, log, 5, start)))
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

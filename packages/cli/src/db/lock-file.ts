// A lock file that one process at a time holds. The file names its holder's process and a token of its own, and is
// linked into place whole, so a reader never sees half of it. A lock whose holder ended is broken by the contender that
// first links it to a tombstone named by its token: a name only that lock ever takes, so of the contenders that saw the
// same ended holder one alone breaks it, and none breaks the lock taken after it.
import { randomBytes } from 'node:crypto'
import { linkSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** Whether a process with this id runs: one of another user, which the signal may not reach, runs too. */
export const isProcessAlive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'EPERM') return true
    if (code === 'ESRCH') return false
    throw error
  }
}

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

// Links `from` to `to`, unless `to` exists or `from` no longer does.
const link = (from: string, to: string) => {
  try {
    linkSync(from, to)
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'EEXIST' || code === 'ENOENT') return false
    throw error
  }
}

const holder = (file: string) => {
  try {
    const [pid, token] = readFileSync(file, 'utf8').split(' ')
    return { pid: Number(pid), token: token! }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

const tombstone = (file: string, token: string) => `${file}.ended-${token}`

// A contender that read an ended holder's token long ago has given up by now, so its tombstone can go.
const tombstoneLife = 10 * 60_000

const removeOldTombstones = (file: string) => {
  const prefix = `${path.basename(file)}.ended-`
  for (const name of readdirSync(path.dirname(file))) {
    const tomb = path.join(path.dirname(file), name)
    if (name.startsWith(prefix) && Date.now() - statSync(tomb).mtimeMs > tombstoneLife) rmSync(tomb, { force: true })
  }
}

// The tombstone is touched before the lock goes, so its age counts from the break, not from when the lock was taken.
const breakLock = (file: string, token: string) => {
  const tomb = tombstone(file, token)
  if (!link(file, tomb)) return
  const now = new Date()
  utimesSync(tomb, now, now)
  rmSync(file, { force: true })
}

/**
 * Takes the lock `file`, waiting while a running process holds it, and returns what gives it back. Synchronous, so that
 * a process gives it back from its exit handler too.
 */
export const lockFile = (file: string, timeoutMs: number, busy: string) => {
  const token = randomBytes(8).toString('hex')
  const draft = `${file}.${token}`
  writeFileSync(draft, `${process.pid} ${token}`)
  try {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      if (link(draft, file)) {
        removeOldTombstones(file)
        return () => rmSync(file, { force: true })
      }
      const held = holder(file)
      if (held && !isProcessAlive(held.pid)) breakLock(file, held.token)
      else if (Date.now() > deadline) throw new Error(busy)
      else sleep(50)
    }
  } finally {
    rmSync(draft, { force: true })
  }
}

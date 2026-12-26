// A lock that one process at a time holds, as Lamport's bakery algorithm gives it, over files in a folder: a contender
// marks itself choosing, takes a ticket one above the highest it reads, waits for every contender still choosing, then
// for every ticket below its own, and holds the lock until it removes its ticket. Each process writes and removes only
// files named by its own id. Files of an ended process are ignored and removed when permissions allow, so the lock
// stays held by one at a time whatever a contender pauses for or wherever it ends.
import { randomBytes } from 'node:crypto'
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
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

// A contender's files: `<pid>-<token>.choosing` while it takes its ticket, `.draft` while it writes the ticket, and
// `.ticket` holding its number until it gives the lock back.
type Entry = { id: string; kind: string; ticket: number }

const readTicket = (file: string) => {
  try {
    return Number(readFileSync(file, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

// The other contenders' entries, those of processes that ended removed; a ticket given back meanwhile is left out.
const entries = (dir: string, own: string, shared: boolean) =>
  readdirSync(dir).flatMap((name): Entry[] => {
    const [id, kind] = name.split('.') as [string, string]
    if (id === own) return []
    if (!isProcessAlive(Number(id.split('-')[0]))) {
      try {
        rmSync(path.join(dir, name), { force: true })
      } catch (error) {
        // A sticky directory leaves removal of another account's stale entries to their owner.
        const code = (error as NodeJS.ErrnoException).code
        if (!shared || (code !== 'EPERM' && code !== 'EACCES')) throw error
      }
      return []
    }
    if (kind !== 'ticket') return [{ id, kind, ticket: 0 }]
    const ticket = readTicket(path.join(dir, name))
    return ticket === undefined ? [] : [{ id, kind, ticket }]
  })

const mkdirShared = (dir: string) => {
  const check = () => {
    const stat = lstatSync(dir, { throwIfNoEntry: false })
    if (!stat) return false
    if (!stat.isDirectory() || (stat.mode & 0o7777) !== 0o1777) throw new Error(`The lock needs a shared directory with mode 1777 at ${dir}`)
    return true
  }
  if (check()) return
  // Set the final mode before publishing the directory so umask cannot make the lock account-private.
  const staging = mkdtempSync(`${dir}.`)
  try {
    chmodSync(staging, 0o1777)
    renameSync(staging, dir)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if ((code !== 'EEXIST' && code !== 'ENOTEMPTY' && code !== 'EPERM') || !check()) throw error
  } finally {
    rmSync(staging, { force: true, recursive: true })
  }
}

/**
 * Takes the lock in the folder `dir`, waiting while running processes are ahead, and returns what gives it back. One
 * that waits longer than `timeoutMs` gives up its place and throws `busy`. Synchronous, so that a process gives the lock
 * back from its exit handler too.
 */
export const lockFile = (dir: string, timeoutMs: number, busy: string, { shared = false } = {}) => {
  const sharedUnix = shared && process.platform !== 'win32'
  if (sharedUnix) mkdirShared(dir)
  else mkdirSync(dir, { recursive: true })
  const id = `${process.pid}-${randomBytes(8).toString('hex')}`
  const file = (kind: string) => path.join(dir, `${id}.${kind}`)

  writeFileSync(file('choosing'), '')
  const ticket = 1 + Math.max(0, ...entries(dir, id, sharedUnix).filter((entry) => entry.kind === 'ticket').map((entry) => entry.ticket))
  writeFileSync(file('draft'), String(ticket))
  if (sharedUnix) chmodSync(file('draft'), 0o644)
  renameSync(file('draft'), file('ticket'))
  rmSync(file('choosing'))
  const giveBack = () => rmSync(file('ticket'), { force: true })

  const deadline = Date.now() + timeoutMs
  const wait = (ahead: (entry: Entry) => boolean) => {
    while (entries(dir, id, sharedUnix).some(ahead)) {
      if (Date.now() > deadline) {
        giveBack()
        throw new Error(busy)
      }
      sleep(20)
    }
  }
  wait((entry) => entry.kind === 'choosing' || entry.kind === 'draft')
  wait((entry) => entry.kind === 'ticket' && (entry.ticket < ticket || (entry.ticket === ticket && entry.id < id)))
  return giveBack
}

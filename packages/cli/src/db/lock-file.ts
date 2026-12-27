// A lock that one process at a time holds, as Lamport's bakery algorithm gives it, over files in a folder: a contender
// marks itself choosing, takes a ticket one above the highest it reads, waits for every contender still choosing, then
// for every ticket below its own, and holds the lock until it removes its ticket. Each process writes and removes only
// files named by its own id, and the files of a process that ended are removed by whoever finds them, which touches no
// running contender: so the lock stays held by one at a time whatever a contender pauses for or wherever it ends.
import { randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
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
const entries = (dir: string, own: string) =>
  readdirSync(dir).flatMap((name): Entry[] => {
    const [id, kind] = name.split('.') as [string, string]
    if (id === own) return []
    if (!isProcessAlive(Number(id.split('-')[0]))) {
      rmSync(path.join(dir, name), { force: true })
      return []
    }
    if (kind !== 'ticket') return [{ id, kind, ticket: 0 }]
    const ticket = readTicket(path.join(dir, name))
    return ticket === undefined ? [] : [{ id, kind, ticket }]
  })

/**
 * Takes the lock in the folder `dir`, waiting while running processes are ahead, and returns what gives it back. One
 * that waits longer than `timeoutMs` gives up its place and throws `busy`. Synchronous, so that a process gives the lock
 * back from its exit handler too.
 */
export const lockFile = (dir: string, timeoutMs: number, busy: string) => {
  mkdirSync(dir, { recursive: true })
  const id = `${process.pid}-${randomBytes(8).toString('hex')}`
  const file = (kind: string) => path.join(dir, `${id}.${kind}`)

  writeFileSync(file('choosing'), '')
  const ticket = 1 + Math.max(0, ...entries(dir, id).filter((entry) => entry.kind === 'ticket').map((entry) => entry.ticket))
  writeFileSync(file('draft'), String(ticket))
  renameSync(file('draft'), file('ticket'))
  rmSync(file('choosing'))
  const giveBack = () => rmSync(file('ticket'), { force: true })

  const deadline = Date.now() + timeoutMs
  const wait = (ahead: (entry: Entry) => boolean) => {
    while (entries(dir, id).some(ahead)) {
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

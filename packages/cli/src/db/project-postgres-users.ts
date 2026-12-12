// The commands of one project share its PostgreSQL. One at a time, under a lock file in its folder, a command starts
// the server or joins the one running, and leaves it after: the last command to leave a server that a command started
// stops it; a server started otherwise, such as by hand, is left running.
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { isProcessAlive, lockFile } from './lock-file'

/**
 * Takes the lock in `dir`, waiting for the command holding it, and returns what gives it back. A lock whose holder
 * ended without giving it back is taken over. Synchronous, so that a command leaves from its exit handler too.
 */
export const lockProjectPostgres = (dir: string, timeoutMs = 120_000) => {
  mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'lock')
  return lockFile(file, timeoutMs, `another protobase command holds ${file}: wait for it to end, or delete the file if none runs`)
}

const usersDir = (dir: string) => path.join(dir, 'users')

// Present while a server that a protobase command started runs: the last command to leave stops it.
const startedFile = (dir: string) => path.join(dir, 'started')

/** The commands using the server, by their files in `users`; those of processes that ended are dropped. */
export const projectPostgresUsers = (dir: string) => {
  if (!existsSync(usersDir(dir))) return []
  return readdirSync(usersDir(dir)).filter((name) => {
    if (isProcessAlive(Number(name.split('-')[0]))) return true
    rmSync(path.join(usersDir(dir), name), { force: true })
    return false
  })
}

/** Under the lock: this command uses the server; returns its file, which `leave` takes. */
export const join = (dir: string) => {
  mkdirSync(usersDir(dir), { recursive: true })
  const file = path.join(usersDir(dir), `${process.pid}-${randomBytes(4).toString('hex')}`)
  writeFileSync(file, '')
  return file
}

/** Under the lock: whether a protobase command started the running server, which then stops once its commands leave. */
export const startedByCommand = (dir: string) => existsSync(startedFile(dir))

/** Under the lock: records whether a protobase command started the running server. */
export const setStartedByCommand = (dir: string, started: boolean) => {
  if (started) writeFileSync(startedFile(dir), '')
  else rmSync(startedFile(dir), { force: true })
}

/** Under the lock: this command stops using the server; returns whether the server should stop now. */
export const leave = (dir: string, file: string) => {
  rmSync(file, { force: true })
  return startedByCommand(dir) && projectPostgresUsers(dir).length === 0
}

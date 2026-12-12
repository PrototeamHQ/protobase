import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { databaseUrl, isPostgresRunning, runningPort, serverOptions } from './server'

const server = { bin: '/nowhere/bin', data: '/nowhere/data', log: '/nowhere/postgres.log', user: 'protobase', password: 'p@ss/', port: 55432 }

describe('postgres server', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'protobase-postgres-server-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('connects over 127.0.0.1 with the password escaped, to the postgres database or the one named', () => {
    expect(databaseUrl(server)).toBe('postgres://protobase:p%40ss%2F@127.0.0.1:55432/postgres')
    expect(databaseUrl(server, 'app')).toBe('postgres://protobase:p%40ss%2F@127.0.0.1:55432/app')
  })

  it('starts on 127.0.0.1 alone, with logical replication and room for its readers', () => {
    expect(serverOptions(55432)).toBe('-p 55432 -c listen_addresses=127.0.0.1 -c wal_level=logical -c max_replication_slots=10 -c max_wal_senders=10')
  })

  it('reads the port of a running server from its postmaster.pid', () => {
    writeFileSync(path.join(dir, 'postmaster.pid'), '4242\n/data\n1797030698\n55999\n/tmp\n127.0.0.1\n  2378241   3211308\nready   \n')
    expect(runningPort(dir)).toBe(55999)
    writeFileSync(path.join(dir, 'postmaster.pid'), '4242\n/data\n')
    expect(() => runningPort(dir)).toThrow('names no port')
  })

  it('knows no server runs before PostgreSQL is installed', () => {
    expect(isPostgresRunning(server)).toBe(false)
  })
})

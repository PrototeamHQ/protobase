import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { databaseUrl, postgresIn } from './postgres'

describe('postgres', () => {
  it('keeps the binaries and the data in the home folder', () => {
    const pg = postgresIn('/home', 'p@ss', 55432)
    expect(pg.data).toBe(path.join('/home', 'data', 'postgres'))
    expect(pg.bin.startsWith(path.join('/home', 'postgres-'))).toBe(true)
  })

  it('connects over 127.0.0.1 with the password escaped', () => {
    expect(databaseUrl(postgresIn('/home', 'p@ss/', 55432))).toBe('postgres://protobase:p%40ss%2F@127.0.0.1:55432/postgres')
  })
})

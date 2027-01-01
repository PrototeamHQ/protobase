import { describe, expect, it, vi } from 'vitest'
import { AppError } from '@protobase/server/internal/config'
import { watchReplica } from '@protobase/server/internal/migrations'
import type { Db } from '@protobase/query'
import { servedConfig } from '../../tests/support/served-config'
import { servedAdmin } from '../project/served-admin'
import { startServe } from './lifecycle'

vi.mock('@protobase/server/internal/migrations', async (real) => ({ ...(await real<typeof import('@protobase/server/internal/migrations')>()), watchReplica: vi.fn() }))
vi.mock('../project/served-admin', () => ({ servedAdmin: vi.fn() }))

const env = { port: 0, databaseUrl: 'postgres://unused/app', requestLog: false, filesCleanupMinutes: 0, runJobs: true, startupChecks: false, trustedProxies: [] }

describe('startServe', () => {
  it('stops watching the replica and drains its pool when the start fails after the watch began', async () => {
    const replica = { state: () => ({ replication: 'streaming' as const }), stop: vi.fn(async () => {}) }
    vi.mocked(watchReplica).mockResolvedValue(replica)
    vi.mocked(servedAdmin).mockRejectedValue(new Error('definitions unreadable'))
    const db = { destroy: vi.fn(async () => {}) } as unknown as Db
    await expect(startServe({ config: servedConfig({ authenticate: () => ({ user: { id: 1, roles: ['admin'] } }) }), env, openDb: () => ({ db }) })).rejects.toThrow('definitions unreadable')
    expect(replica.stop).toHaveBeenCalledTimes(1)
    expect(db.destroy).toHaveBeenCalledTimes(1)
  })

  it('refuses to start on a placeholder or short secret before opening the database', async () => {
    const openDb = vi.fn()
    const start = (secret: string) => startServe({ config: servedConfig({ secret, authenticate: () => ({ user: { id: 1, roles: ['admin'] } }) }), env, openDb })
    await expect(start('change-me-generate-with-openssl-rand-base64-32')).rejects.toThrow(AppError)
    await expect(start('too-short')).rejects.toThrow(/at least 32 bytes/)
    expect(openDb).not.toHaveBeenCalled()
  })
})

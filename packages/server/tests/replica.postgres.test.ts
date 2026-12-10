import { describe, expect, it } from 'vitest'
import { readReplica } from '../src/replica/read-replica'
import { watchReplica } from '../src/replica/watch-replica'
import { openPostgresDatabase, postgresTemplateReady } from '../../../test-support/postgres-database'

const ready = await postgresTemplateReady('empty')

describe.skipIf(!ready)('read replica on a primary', () => {
  it('reads that the database is no replica, with every column a standby answers', async () => {
    const database = await openPostgresDatabase('empty')
    expect(await readReplica(database.db)).toEqual({ inRecovery: false, receiving: false, receiverStatus: null, replayedAll: true, replayedAt: null, replayAgeSeconds: null })
  })

  it('names no replication, and reads no more', async () => {
    const database = await openPostgresDatabase('empty')
    const watch = await watchReplica(database.db, (error) => {
      throw error
    })
    expect(watch.state()).toBeUndefined()
    await watch.stop()
  })
})

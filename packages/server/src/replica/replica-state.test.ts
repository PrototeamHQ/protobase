import { describe, expect, it } from 'vitest'
import { farBehindSeconds, replicaState, type ReplicaRow } from './replica-state'

// 2026-08-01T12:00:00Z
const replayedAt = 1_785_585_600

const replica = (row: Partial<ReplicaRow> = {}): ReplicaRow => ({ inRecovery: true, receiving: true, receiverStatus: 'streaming', replayedAll: true, replayedAt, replayAgeSeconds: 1, ...row })

describe('replicaState', () => {
  it('is nothing on a primary', () => {
    expect(replicaState({ inRecovery: false, receiving: false, receiverStatus: null, replayedAll: true, replayedAt: null, replayAgeSeconds: null })).toBeUndefined()
  })

  it('streams while the receiver streams and the replica applied all it received', () => {
    expect(replicaState(replica())).toEqual({ replication: 'streaming' })
  })

  it('streams when its newest change is old but it applied all it received, as on a primary nobody writes to', () => {
    expect(replicaState(replica({ replayAgeSeconds: 86_400 }))).toEqual({ replication: 'streaming' })
  })

  it('streams while what it has yet to apply is at most 5 minutes old', () => {
    expect(replicaState(replica({ replayedAll: false, replayAgeSeconds: farBehindSeconds }))).toEqual({ replication: 'streaming' })
  })

  it('is behind once what it has yet to apply is more than 5 minutes old, saying when its newest change was made', () => {
    expect(replicaState(replica({ replayedAll: false, replayAgeSeconds: farBehindSeconds + 1 }))).toEqual({ replication: 'behind', replayedAt: '2026-08-01T12:00:00.000Z' })
  })

  it('streams while it has applied nothing since it started, as how far behind it is is unknown', () => {
    expect(replicaState(replica({ replayedAll: false, replayedAt: null, replayAgeSeconds: null }))).toEqual({ replication: 'streaming' })
  })

  it('is disconnected without a receiver, however current it was', () => {
    expect(replicaState(replica({ receiving: false, receiverStatus: null }))).toEqual({ replication: 'disconnected', replayedAt: '2026-08-01T12:00:00.000Z' })
  })

  it('is disconnected while its receiver waits, starts or stops', () => {
    for (const receiverStatus of ['waiting', 'starting', 'stopping', 'restarting', 'stopped']) expect(replicaState(replica({ receiverStatus }))).toEqual({ replication: 'disconnected', replayedAt: '2026-08-01T12:00:00.000Z' })
  })

  it('takes a receiver whose status the role may not read for a streaming one', () => {
    expect(replicaState(replica({ receiverStatus: null }))).toEqual({ replication: 'streaming' })
  })

  it('leaves out when its newest change was made before it applied any', () => {
    expect(replicaState(replica({ receiving: false, replayedAt: null, replayAgeSeconds: null }))).toEqual({ replication: 'disconnected' })
  })
})

// What `readReplica` read from a Postgres 18 primary and its streaming standby, as a role without pg_read_all_stats:
// streaming, with the primary stopped, and with replay paused while the primary wrote.
describe('replicaState of rows a real standby answered', () => {
  const read = { inRecovery: true, replayedAt: 1796894674.4099 }

  it('is nothing on the primary', () => {
    expect(replicaState({ inRecovery: false, receiving: false, receiverStatus: null, replayedAll: true, replayedAt: null, replayAgeSeconds: null })).toBeUndefined()
  })

  it('streams while the standby streams', () => {
    expect(replicaState({ ...read, receiving: true, receiverStatus: null, replayedAll: true, replayAgeSeconds: 0.38313 })).toEqual({ replication: 'streaming' })
  })

  it('is disconnected once the primary stopped', () => {
    expect(replicaState({ ...read, receiving: false, receiverStatus: null, replayedAll: true, replayAgeSeconds: 7.771844 })).toEqual({ replication: 'disconnected', replayedAt: '2026-12-10T09:24:34.409Z' })
  })

  it('is behind while replay is paused, once it is 5 minutes behind', () => {
    const paused = { ...read, receiving: true, receiverStatus: null, replayedAll: false }
    expect(replicaState({ ...paused, replayAgeSeconds: 20.490703 })).toEqual({ replication: 'streaming' })
    expect(replicaState({ ...paused, replayAgeSeconds: 320.490703 })).toEqual({ replication: 'behind', replayedAt: '2026-12-10T09:24:34.409Z' })
  })
})

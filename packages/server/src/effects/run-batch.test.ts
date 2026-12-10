import { describe, expect, it } from 'vitest'
import { effect, type EffectChange, type EffectContext, type EffectModel, type EffectResult } from '@protobase/schema'
import type { ClaimedChange } from './pending-store'
import { actedOn, runBatch } from './run-batch'

const model: EffectModel = { name: 'domain_dns', field: 'records', on: ['target'] }
const context = (signal = new AbortController().signal): EffectContext => ({ db: undefined as never, signal })

const claimed = (key: string, before: Record<string, unknown> | null, after: Record<string, unknown> | null): ClaimedChange => ({ key, before, after, sequence: key, attempts: 0, claim: 'c' })

const batch = [claimed('1', null, { id: 1, target: 'a' }), claimed('2', { id: 2, target: 'a', records: ['r-2'] }, { id: 2, target: 'b' })]

const withRun = (run: (changes: EffectChange<any>[]) => Promise<EffectResult[]>) => effect({ name: 'domain_dns', on: ['target'], run })

describe('runBatch', () => {
  it('gives run every change at once, with the handle of what it last acted on, and each its result', async () => {
    const seen: EffectChange<any>[][] = []
    const outcomes = await runBatch(withRun(async (changes) => (seen.push(changes), [{ ok: true, value: ['r-1'] }, { ok: false, error: 'refused' }])), model, batch, context())
    expect(seen).toEqual([[{ key: '1', before: null, after: { id: 1, target: 'a' }, value: null }, { key: '2', before: { id: 2, target: 'a', records: ['r-2'] }, after: { id: 2, target: 'b' }, value: ['r-2'] }]])
    expect(outcomes).toEqual([{ change: batch[0], ok: true, value: ['r-1'] }, { change: batch[1], ok: false, error: 'refused' }])
  })

  it('fails every change of a run that throws or gives other than one result per change', async () => {
    expect(await runBatch(withRun(async () => Promise.reject(new Error('down'))), model, batch, context())).toEqual(batch.map((change) => ({ change, ok: false, error: 'down' })))
    const error = 'Effect domain_dns gave 1 results for 2 changes: give one per change, in their order'
    expect(await runBatch(withRun(async () => [{ ok: true }]), model, batch, context())).toEqual(batch.map((change) => ({ change, ok: false, error })))
  })

  it('fails every change of a run that throws before it returns a promise', async () => {
    const throws = withRun(() => {
      throw new Error('down')
    })
    expect(await runBatch(throws, model, batch, context())).toEqual(batch.map((change) => ({ change, ok: false, error: 'down' })))
  })

  it('throws what a run cut off by the job threw, failing none of its changes', async () => {
    const stop = new AbortController()
    stop.abort()
    await expect(runBatch(withRun(async () => Promise.reject(new Error('aborted'))), model, batch, context(stop.signal))).rejects.toThrow('aborted')
  })
})

describe('actedOn', () => {
  it('is the record the run acted on with the handle it wrote back, or as it was without one', () => {
    expect(actedOn(model, { change: batch[0]!, ok: true, value: ['r-1'] })).toEqual({ id: 1, target: 'a', records: ['r-1'] })
    expect(actedOn(model, { change: batch[0]!, ok: true })).toEqual({ id: 1, target: 'a' })
    expect(actedOn(model, { change: claimed('3', { id: 3 }, null), ok: true, value: null })).toBeNull()
  })

  it('keeps the handle the run was given without a value, though its after was captured before that handle was written', () => {
    const stale = claimed('2', { id: 2, target: 'a', records: ['r-2'] }, { id: 2, target: 'b', records: null })
    expect(actedOn(model, { change: stale, ok: true })).toEqual({ id: 2, target: 'b', records: ['r-2'] })
  })
})

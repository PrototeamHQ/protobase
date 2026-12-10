import { describe, expect, it } from 'vitest'
import { effect, f, resource } from '@protobase/schema'
import { ownership, pendingChanges, type SourceChange, type WatchedEffect } from './pending-changes'

const dns = effect.each({ name: 'domain_dns', on: ['target'], when: 'active = true', delete: () => undefined })

const domains = resource('domains')
  .table('domains')
  .fields({ id: f.integer().readOnly(), target: f.text(), note: f.text().optional(), active: f.boolean(), deleted_at: f.timestamp().optional().readOnly(), records: f.json().optional().readOnly().effect(dns) })
  .primaryKey((r) => r.id)
  .softDelete((r) => r.deleted_at)
const model = domains.toModel()
const watched: WatchedEffect[] = [{ resource: 'domains', effect: model.effects![0]!, owns: ownership(model, model.effects![0]!) }]

const record = (target: string, more: Record<string, unknown> = {}) => ({ id: 1, target, note: null, active: true, deleted_at: null, records: null, ...more })

const change = (sequence: number, before: Record<string, unknown> | undefined, after: Record<string, unknown> | undefined, changed: string[] = []): SourceChange => ({
  resource: 'domains',
  key: '1',
  ...(before && { before }),
  ...(after && { after }),
  changed,
  sequence: String(sequence),
})

describe('pendingChanges', () => {
  it('takes an insert, an update of a field in on, and a delete', () => {
    const a = record('a')
    const b = record('b')
    expect(pendingChanges(watched, [change(1, undefined, a)])).toEqual([{ effect: 'domain_dns', key: '1', before: null, after: a, sequence: '1' }])
    expect(pendingChanges(watched, [change(2, a, b, ['target'])])).toEqual([{ effect: 'domain_dns', key: '1', before: a, after: b, sequence: '2' }])
    expect(pendingChanges(watched, [change(3, b, undefined)])).toEqual([{ effect: 'domain_dns', key: '1', before: b, after: null, sequence: '3' }])
  })

  it('leaves out an update of other fields, the handle written back among them, and changes of other resources', () => {
    const a = record('a')
    expect(pendingChanges(watched, [change(1, a, { ...a, note: 'x' }, ['note']), change(2, a, { ...a, records: ['r'] }, ['records'])])).toEqual([])
    expect(pendingChanges(watched, [{ ...change(1, undefined, a), resource: 'other' }])).toEqual([])
  })

  it('takes when turning true as a create and turning false, or a soft delete, as a delete, and nothing while it does not hold', () => {
    const off = record('a', { active: false })
    const on = record('a')
    expect(pendingChanges(watched, [change(1, off, on, ['active'])])).toEqual([{ effect: 'domain_dns', key: '1', before: null, after: on, sequence: '1' }])
    expect(pendingChanges(watched, [change(2, on, off, ['active'])])).toEqual([{ effect: 'domain_dns', key: '1', before: on, after: null, sequence: '2' }])
    expect(pendingChanges(watched, [change(3, on, { ...on, deleted_at: '2026-12-09T10:00:00Z' }, ['deleted_at'])])).toEqual([{ effect: 'domain_dns', key: '1', before: on, after: null, sequence: '3' }])
    expect(pendingChanges(watched, [change(4, off, { ...off, target: 'b' }, ['target']), change(5, undefined, off)])).toEqual([])
  })

  it("folds one record's changes into one, from the first before to the last after", () => {
    const a = record('a')
    const b = record('b')
    const c = record('c')
    expect(pendingChanges(watched, [change(1, a, b, ['target']), change(2, b, { ...b, note: 'x' }, ['note']), change(3, b, c, ['target'])])).toEqual([{ effect: 'domain_dns', key: '1', before: a, after: c, sequence: '3' }])
    expect(pendingChanges(watched, [change(1, undefined, a), change(2, a, undefined)])).toEqual([{ effect: 'domain_dns', key: '1', before: null, after: null, sequence: '2' }])
  })
})

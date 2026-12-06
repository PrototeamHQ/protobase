import { describe, expect, it } from 'vitest'
import type { Snapshot } from '../snapshot/snapshot-file'
import { frameworkRow, tablesModel } from './record-rows'

const entry = (digest: string) => ({ version: 1, digest, table: { name: 'orders' } as { name: string; schema?: string } })

const snapshot = (resources: Record<string, ReturnType<typeof entry>>): Snapshot => ({
  format: 1,
  protobaseVersion: '1.0.0',
  endsAt: { id: 'change' },
  modelHash: 'hash',
  model: { modules: { changes: { lastStep: 2, replaceables: {}, resources: { capture: resources } } } },
  decisions: { modules: { kept: [], archived: [] }, organizations: { everOn: false, defaultOrganization: null } },
  physical: {},
})

describe('tablesModel', () => {
  it("keeps the objects of each resource that stay as they were, and leaves the rest to the objects on the app's tables", () => {
    const before = snapshot({ orders: entry('a'), lines: entry('b'), gone: entry('c') })
    const next = snapshot({ orders: entry('a'), lines: entry('changed'), added: entry('d') })
    expect(tablesModel(before, next)).toEqual({ modules: { changes: { lastStep: 2, replaceables: {}, resources: { capture: { orders: entry('a') } } } } })
    expect(tablesModel(undefined, next)).toEqual({ modules: { changes: { lastStep: 2, replaceables: {} } } })
  })

  it('keeps the objects of a resource whose table is now named with its schema, which the tables leave as they were', () => {
    const named = { ...entry('a'), table: { schema: 'public', name: 'orders' } }
    const next = snapshot({ orders: named, added: entry('d') })
    expect(tablesModel(snapshot({ orders: entry('a') }), next)).toEqual({ modules: { changes: { lastStep: 2, replaceables: {}, resources: { capture: { orders: named } } } } })
  })

  it("keeps a formula's column under a renamed field, which no statement drops, and not a rollup's function, which one does", () => {
    const computed = (rollups: Record<string, ReturnType<typeof entry>>, formulas: Record<string, ReturnType<typeof entry>>): Snapshot => ({
      ...snapshot({}),
      model: { modules: { computed: { lastStep: 1, replaceables: {}, resources: { rollups, formulas } } } },
    })
    const before = computed({ 'orders.total': entry('a') }, { 'orders.net': entry('b') })
    const next = computed({ 'orders.grand_total': entry('a') }, { 'orders.net_total': entry('b') })
    expect(tablesModel(before, next)).toEqual({ modules: { computed: { lastStep: 1, replaceables: {}, resources: { formulas: { 'orders.net_total': entry('b') } } } } })
  })
})

describe('frameworkRow', () => {
  it("records the snapshot's own hash for its whole model, another for part of it, and is unfinished while statements follow", () => {
    const committed = snapshot({ orders: entry('a') })
    expect(frameworkRow('change', committed, committed.model, committed.decisions, true, undefined)).toMatchObject({ id: 'change', number: null, name: 'protobase 1.0.0', model: { modelHash: 'hash' }, completed: true })
    const part = frameworkRow('change:tables', committed, tablesModel(undefined, committed), committed.decisions, false, 'select 1;\n')
    expect(part).toMatchObject({ additive: false, completed: false, afterSql: 'select 1;\n' })
    expect(part.model === 'inherited' ? '' : part.model.modelHash).not.toBe('hash')
  })
})

import { describe, expect, it } from 'vitest'
import { noInput } from '@protobase/server/internal'
import type { Snapshot } from '../snapshot/snapshot-file'
import { neededModel, replayedModules } from './replay-inputs'

const snapshot = (model: Snapshot['model']): Snapshot => ({
  format: 1,
  protobaseVersion: '1.0.0',
  endsAt: { id: 'first' },
  modelHash: 'hash',
  model,
  decisions: { modules: { kept: [], archived: [] }, organizations: { everOn: false, defaultOrganization: null } },
  physical: {},
})

describe('replayedModules', () => {
  it('adds the modules the snapshot keeps that the config no longer needs, when the database lacks them', () => {
    const committed = snapshot({ modules: { jobs: { lastStep: 1, replaceables: { functions: 5 } } } })
    expect(replayedModules({ limits: noInput }, committed, undefined)).toEqual({ limits: noInput, jobs: { names: {}, resources: {} } })
    expect(replayedModules({ limits: noInput }, committed, committed)).toEqual({ limits: noInput })
  })
})

describe('neededModel', () => {
  const entry = { version: 1, digest: 'd', table: { name: 'orders' } }
  const input = { table: { name: 'orders' }, input: {} }
  const model: Snapshot['model'] = { modules: { computed: { lastStep: 1, replaceables: {}, resources: { formulas: { total: entry }, rollups: { count: entry } } } } }

  it("keeps the objects of the resources the config needs, and leaves out a group, then the resources, that the others leave empty", () => {
    const both = { computed: { names: {}, resources: { formulas: { total: input }, rollups: { count: input } } } }
    expect(neededModel(model, both)).toEqual(model)
    // The formula no longer named, which the snapshot keeps as its replaceable has no `drop`.
    const rollup = { computed: { names: {}, resources: { rollups: { count: input } } } }
    expect(neededModel(model, rollup).modules!.computed).toEqual({ lastStep: 1, replaceables: {}, resources: { rollups: { count: entry } } })
    // Both kept for older code only.
    const kept = { computed: { names: {}, resources: { formulas: { total: { ...input, kept: true } } } } }
    expect(neededModel(model, kept).modules!.computed).toEqual({ lastStep: 1, replaceables: {} })
  })
})

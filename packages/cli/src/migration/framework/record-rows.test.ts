import { describe, expect, it } from 'vitest'
import type { Snapshot } from '../snapshot/snapshot-file'
import { frameworkRow } from './record-rows'

const entry = (digest: string) => ({ version: 1, digest, table: { name: 'orders' } as { name: string; schema?: string } })

const snapshot = (resources: Record<string, ReturnType<typeof entry>>): Snapshot => ({
  format: 1,
  protobaseVersion: '1.0.0',
  endsAt: { id: 'change' },
  modelHash: 'hash',
  model: { modules: { changes: { lastStep: 2, replaceables: {}, resources: { triggers: resources } } } },
  decisions: { modules: { kept: [], archived: [] }, organizations: { everOn: false, defaultOrganization: null } },
  physical: {},
})

describe('frameworkRow', () => {
  it("records the snapshot's own hash for its model, another for a model kept as the database has it, and is unfinished while statements follow", () => {
    const committed = snapshot({ orders: entry('a') })
    expect(frameworkRow('change', committed, committed.model, committed.decisions, true, undefined)).toMatchObject({ id: 'change', number: null, name: 'protobase 1.0.0', model: { modelHash: 'hash' }, completed: true })
    const part = frameworkRow('change', committed, snapshot({}).model, committed.decisions, false, 'select 1;\n')
    expect(part).toMatchObject({ additive: false, completed: false, afterSql: 'select 1;\n' })
    expect(part.model === 'inherited' ? '' : part.model.modelHash).not.toBe('hash')
  })
})

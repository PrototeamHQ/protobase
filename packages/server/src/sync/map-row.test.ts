import { describe, expect, it } from 'vitest'
import { f, resource, syncSource, type SyncSpec } from '@protobase/schema'
import { buildRegistry } from '../registry'
import { mapRow, personIn } from './map-row'
import { syncedOf } from './synced'

const crm = syncSource({ name: 'crm', url: 'https://crm.example.com', every: '1 minute' })

const mapped = (more: Partial<SyncSpec>, row: Record<string, unknown>) => {
  const contacts = resource('contacts').table('contacts').fields({ id: f.integer().readOnly(), external_id: f.text().optional().readOnly(), name: f.text().readOnly(), score: f.integer().optional().readOnly() }).primaryKey((r) => r.id)
    .sync(crm, { path: 'contacts', rows: 'rows', key: { from: 'id', into: 'external_id' }, everything: () => ({}), changed: () => ({}), map: { name: 'name.full', score: 'score' }, ...more })
  const registry = buildRegistry([contacts])
  return mapRow(syncedOf(registry)[0]!, registry, row)
}
const ada = { id: 7, name: { full: 'Ada' }, score: '12' }

describe('mapRow', () => {
  it('fills the fields the map names, and drops the rest of the row', () => {
    expect(mapped({}, { ...ada, owner: 'Ben' })).toEqual({ row: { key: '7', values: { name: 'Ada', score: 12 }, lookups: [], unmatched: [] } })
  })

  it('has when the row was last changed and by whom, where the source says', () => {
    expect(mapped({ changedAt: 'meta.at', changedBy: ['meta.by'] }, { ...ada, meta: { at: '2026-04-03T10:30:00.123+02:00', by: 31 } })).toMatchObject({ row: { at: '2026-04-03T08:30:00.123Z', person: '31' } })
  })

  it('takes the row all the same when that is missing or no time', () => {
    for (const meta of [undefined, {}, { at: null, by: null }, { at: 'yesterday', by: '' }]) {
      expect(mapped({ changedAt: 'meta.at', changedBy: ['meta.by'] }, { ...ada, meta })).toEqual({ row: { key: '7', values: { name: 'Ada', score: 12 }, lookups: [], unmatched: [] } })
    }
  })

  it('sets a row aside whose value does not fit, by its id and with why', () => {
    expect(mapped({}, { ...ada, score: 'high' })).toEqual({ key: '7', problem: 'score “high” is not a number' })
    expect(mapped({}, { name: { full: 'Ada' } })).toEqual({ key: '', problem: 'has no id at "id"' })
  })
})

describe('personIn', () => {
  it('is the first of the places that names someone', () => {
    const definition = { changedBy: ['updated_by', 'created_by'] } as unknown as Parameters<typeof personIn>[0]
    expect(personIn(definition, { updated_by: 'u2', created_by: 'u1' })).toBe('u2')
    expect(personIn(definition, { updated_by: null, created_by: 'u1' })).toBe('u1')
    expect(personIn(definition, {})).toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import { f, resource, syncSource } from '@protobase/schema'
import { buildRegistry } from '../registry'
import { syncedOf } from './synced'

const crm = syncSource({ name: 'crm', url: 'https://crm.test', every: '1 minute' })
const places = resource('places').table('places').fields({ land: f.text(), code: f.text() }).primaryKey((r) => [r.land, r.code])
const companies = resource('companies').table('companies')
  .fields({ id: f.integer().readOnly(), code: f.text(), number: f.integer().optional().formula('id + 1000'), secret: f.text().encrypted(), logo: f.file().optional(), place: f.relation('places').columns(['land', 'place_code']), contacts: f.integer().rollup({ from: 'contacts', via: 'company_id', fn: 'count' }) })
  .primaryKey((r) => r.id)
  .reader('shown', { field: f.text(), reads: (r) => [r.code], compute: (rows) => rows.map(({ code }) => String(code)) })

const foundBy = (matchBy: string) => {
  const contacts = resource('contacts').table('contacts')
    .fields({ id: f.integer().readOnly(), external_id: f.text().optional().readOnly(), company_id: f.relation('companies').optional().readOnly() })
    .primaryKey((r) => r.id)
    .sync(crm, { path: 'contacts', rows: 'rows', key: { from: 'id', into: 'external_id' }, everything: () => ({}), changed: () => ({}), map: { company_id: { from: 'company', matchBy } } })
  return () => syncedOf(buildRegistry([contacts, companies, places]))
}

describe('a relation a sync finds by a field of the other record', () => {
  it.each(['id', 'code', 'number', 'contacts'])('may be found by "%s"', (matchBy) => {
    expect(foundBy(matchBy)()).toHaveLength(1)
  })

  it.each(['nowhere', 'shown', 'secret', 'logo', 'place'])('stops the app at startup when no value can be compared with "%s"', (matchBy) => {
    expect(foundBy(matchBy)).toThrow(`Resource "contacts": its sync finds "company_id" by "${matchBy}", which is not a field of "companies" that a value of the source can be compared with`)
  })
})

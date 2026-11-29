import { describe, expect, it } from 'vitest'
import { f, resource } from '@protobase/schema'
import { compiled } from '../../../test-support/compile-sql'
import { sql } from 'kysely'
import { etagOf, ifMatchCheckable, ifMatchCondition } from './etag'
import { sha256Hex } from './hash'
import { buildRegistry } from './registry'
import { etagAlias } from './sql-parts'

const registry = buildRegistry([
  resource('notes').table('notes').fields({ id: f.integer().readOnly(), version: f.integer().readOnly() }).primaryKey((r) => r.id),
  resource('tags').table('tags').fields({ id: f.integer().readOnly(), name: f.text() }).primaryKey((r) => r.id),
])
const notes = registry.find('notes')!
const where = (ifMatch: string) => ifMatchCondition(notes, ifMatch).map((condition) => compiled(sql`${condition}`))

describe('If-Match in the statement', () => {
  it('compares the hash of the ETag column with each version tag sent, weak ones too', () => {
    expect(where('"vaaa", W/"vbbb"')).toEqual([{ sql: `left(encode(sha256(convert_to(coalesce("version"::text, 'null'), 'UTF8')), 'hex'), 32) in ($1, $2)`, parameters: ['aaa', 'bbb'] }])
  })

  it('matches nothing for tags of another kind, and checks nothing for *', () => {
    expect(where('"habc", "tabc"')).toEqual([{ sql: 'false', parameters: [] }])
    expect(where('*')).toEqual([])
  })

  it('is only for a table with an ETag column, or *', () => {
    expect(ifMatchCheckable(notes, '"vabc"')).toBe(true)
    expect(ifMatchCheckable(registry.find('tags')!, '"habc"')).toBe(false)
    expect(ifMatchCheckable(registry.find('tags')!, '*')).toBe(true)
  })

  it('hashes the ETag column as etagOf hashes its text', async () => {
    expect(await etagOf(notes, { [etagAlias]: '7' }, {})).toBe(`"v${(await sha256Hex('7')).slice(0, 32)}"`)
  })
})

import { describe, expect, it } from 'vitest'
import { sql } from 'kysely'
import { checkFilter, f, parseFilter, resource } from '@protobase/schema'
import { compiled } from '../../../test-support/compile-sql'
import { columnRef } from './columns'
import { compileFilter } from './compile-filter'
import { readableLink } from './readable-link'
import { withLookupRead } from './lookup-read'
import { lookupRead } from './linked-read'
import { shownWhereOf, withShownWhere } from './shown-where'

const builds = resource('builds').table('builds').fields({ id: f.integer(), organization_id: f.integer(), gone_at: f.timestamp().optional() }).primaryKey((r) => r.id).tenant((r) => r.organization_id).softDelete((r) => r.gone_at).toModel()
const tickets = resource('tickets').table('tickets').fields({ id: f.integer(), build_id: f.relation('builds').optional().filterable() }).primaryKey((r) => r.id).toModel()

const notes = resource('notes').table('notes').fields({ id: f.integer(), ticket_id: f.relation('tickets'), build_id: f.relation('builds').lookup({ via: 'ticket_id', field: 'build_id' }) }).primaryKey((r) => r.id).toModel()

const shown = sql<boolean>`shown`
const build = withShownWhere(tickets.fields.build_id!, shown as never)
const model = { ...tickets, fields: { ...tickets.fields, build_id: build } }
const compile = (text: string) => {
  const parsed = parseFilter(text)
  const checked = parsed.ok && checkFilter(model, parsed.ast!)
  if (!checked || !checked.ok) throw new Error('The test filter does not check')
  return compiled(sql`${compileFilter(model, checked.filter)}`).sql
}

describe('a field shown on some rows only', () => {
  it('is null on the rest wherever it is read', () => {
    expect(compiled(columnRef(build)).sql).toBe('case when shown then "t"."build_id" end')
  })

  it('filters on the bare column, whose index serves it, and on what shows it', () => {
    expect(compile('build_id = 1')).toBe('("t"."build_id" = $1 and shown)')
    expect(compile('isNull(build_id)')).toBe('("t"."build_id" is null or not shown)')
  })

  it('is null under NOT, so a row is never left out for the value it hides', () => {
    expect(compile('NOT build_id = 1')).toBe('not case when shown then "t"."build_id" = $1 end')
  })

  it('is null as the value of a lookup, of the one record there is and of one picked, and as empty to a filter', () => {
    const read = { model: tickets, scope: {}, value: build, match: tickets.fields.id!, link: notes.fields.ticket_id! }
    const hidden = 'case when shown then "t"."build_id" end'
    const plain = withLookupRead(notes.lookups!.build_id!, lookupRead(read))
    const picked = withLookupRead(notes.lookups!.build_id!, lookupRead({ ...read, pick: { filter: { parents: [] }, prefer: [], sort: [], rows: [] } }))
    expect(compiled(columnRef(plain)).sql).toContain(`${hidden} as v`)
    expect(compiled(columnRef(picked)).sql).toContain(`${hidden} as "__pb_picked"`)
    expect(compiled(sql`${compileFilter(notes, { kind: 'isNull', field: plain, span: { start: 0, end: 0 } })}`).sql).toContain(`${hidden} is not null`)
  })

  it('keeps its condition in a copy, and out of JSON', () => {
    expect(shownWhereOf({ ...build })).toBe(shown)
    expect(JSON.parse(JSON.stringify(build))).toEqual(JSON.parse(JSON.stringify(tickets.fields.build_id)))
  })
})

describe('readableLink', () => {
  it('matches the link with a record inside the scope, a soft-deleted one too', () => {
    expect(compiled(sql`${readableLink(['build_id'], builds, { tenantValue: 7 })!}`)).toMatchObject({
      sql: 'exists (select from (select "t"."id" as "k0" from "builds" as "t" where "t"."organization_id" = $1) as l where "l"."k0" = "t"."build_id")',
      parameters: [7],
    })
  })

  it('is needless for a scope that keeps no record out', () => {
    expect(readableLink(['build_id'], builds, { everyTenant: true })).toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import { DummyDriver, Kysely, sql, type SqlBool, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely'
import { f, resource } from '@protobase/schema'
import { checkedFilter } from './filter-input'
import { buildRegistry } from './registry'
import { checkBefore, checkNone, checkWritten, noteWrittenKey, parentChanged, ranksAbove, refusedAsWritten, refusedBefore, refusedByParent, refusedCheck } from './write-checks'

const db = new Kysely<never>({ dialect: { createAdapter: () => new PostgresAdapter(), createDriver: () => new DummyDriver(), createIntrospector: (k) => new PostgresIntrospector(k), createQueryCompiler: () => new PostgresQueryCompiler() } })

const cards = resource('cards').table('cards').fields({ id: f.integer().readOnly().filterable(), title: f.text().filterable() }).primaryKey((r) => r.id)
const entry = buildRegistry([cards]).find('cards')!
const notFrozen = checkedFilter(entry.model, 'title != "frozen"')
const databaseError = (code: string) => Object.assign(new Error('refused'), { code })

describe('write checks', () => {
  it('add nothing without a filter', () => {
    expect(checkBefore(entry, [1], undefined, [])).toEqual([])
    expect(checkWritten(entry, undefined)).toEqual([])
  })

  it('store a check’s outcome, then raise its own code from a constant block unless it passed', () => {
    const [outcome, raise] = checkBefore(entry, [1], undefined, [], notFrozen).map((statement) => statement.compile(db))
    expect(outcome!.sql).toMatch(/^select set_config\(\$1, case when exists \(select from "cards" as t where "id" = \$2 and .+\) or not exists \(select from "cards" as t where "id" = \$\d+\) then 'pass' else 'fail' end, true\)$/)
    expect(outcome!.parameters.slice(0, 2)).toEqual(['protobase.write_check', 1])
    expect(raise!.sql).toBe(`do $$ begin if current_setting('protobase.write_check', true) is distinct from 'pass' then raise exception using errcode = 'PW001', message = 'A write check refused the write'; end if; end $$`)
    expect(raise!.parameters).toEqual([])
  })

  it('pass a record before the write that is gone or no longer as read, so the write answers 404, 409 or 412', () => {
    const [outcome] = checkBefore(entry, [1], undefined, [sql<SqlBool>`t.version = 3`], notFrozen).map((statement) => statement.compile(db))
    expect(outcome!.sql).toMatch(/ or not exists \(select from "cards" as t where "id" = \$\d+ and t\.version = 3\) then 'pass'/)
  })

  it('check the row as written by the key its write left, and pass when it wrote none', () => {
    expect(noteWrittenKey(entry).compile(db).sql).toBe(`set_config($1, json_build_object($2::text, t."id")::text, true) is not null`)
    const [outcome, raise] = checkWritten(entry, undefined, notFrozen).map((statement) => statement.compile(db))
    expect(outcome!.sql).toContain(`case when nullif(current_setting($2, true), '') is null or exists (select from "cards" as t where (t."id") = (select w."id" from json_populate_record(null::"cards", nullif(current_setting($3, true), '')::json) as w) and `)
    expect(raise!.sql).toContain(`errcode = '${refusedAsWritten}'`)
  })

  it('store what a check found, and raise with it as the detail unless it found nothing', () => {
    const [outcome, raise] = checkNone(ranksAbove, sql<string | null>`null`).map((statement) => statement.compile(db))
    expect(outcome!.sql).toBe(`select set_config($1, coalesce(null, 'pass'), true)`)
    expect(raise!.sql).toContain(`raise exception using errcode = '${ranksAbove}', message = 'A write check refused the write', detail = current_setting('protobase.write_check', true)`)
  })

  it('tell their own refusals from other database errors', () => {
    expect(refusedCheck(databaseError(refusedBefore))).toBe(refusedBefore)
    expect(refusedCheck(databaseError(refusedAsWritten))).toBe(refusedAsWritten)
    for (const code of [refusedByParent, parentChanged, ranksAbove]) expect(refusedCheck(databaseError(code))).toBe(code)
    expect(refusedCheck(databaseError('23505'))).toBeUndefined()
    expect(refusedCheck(new Error('other'))).toBeUndefined()
  })
})

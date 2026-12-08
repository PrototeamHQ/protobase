import { describe, expect, it } from 'vitest'
import { recordBlock, type RecordRow } from '../record/record-block'
import type { DirMigration } from '../record/migration-dir'
import { frameworkEntries, frameworkSplit } from './framework-entries'
import type { FrameworkSteps } from './framework-steps'

const row: RecordRow = { id: 'id-1', number: 1, name: '001_auth', protobaseVersion: '1.0.0', model: { model: {}, modelHash: 'hash', physical: {} }, decisions: {}, additive: true, completed: true }
const file = (name: string, text = 'select 1;\n'): DirMigration => ({ file: name, text, id: undefined, after: undefined })
const stating = (name: string) => file(name, `select 1;\n${recordBlock({ ...row, id: name }, null)}`)
const inheriting = (name: string) => file(name, `select 1;\n${recordBlock({ ...row, id: name, model: 'inherited' }, null)}`)

describe('frameworkSplit', () => {
  it("puts the framework's steps first, or after the last pending file that states the framework's model", () => {
    expect(frameworkSplit([file('001_orders.sql'), inheriting('002_own.sql')])).toBe(0)
    expect(frameworkSplit([stating('001_auth.sql'), file('001_message_search.sql'), stating('002_jobs.sql'), file('003_orders.sql')])).toBe(3)
    expect(frameworkSplit([])).toBe(0)
  })
})

describe('frameworkEntries', () => {
  const record = { ...row, id: 'change-1', number: null, completed: false, afterSql: 'update a set b = 1;\n' }
  const steps = (parts: Partial<FrameworkSteps>): FrameworkSteps => ({ tables: [], objects: [], breaks: [], checks: [], revived: [], next: undefined as never, record, signed: [], ...parts })

  it("puts the tables before the app's migrations, unrecorded, and records the whole change with the objects after them", () => {
    const { first, last } = frameworkEntries(steps({ tables: [{ name: 'jobs', text: '-- Jobs.\ncreate table a ();\n' }], objects: [{ name: 'computed', text: '-- Rollups.\ncreate trigger t;\n' }] }))
    expect(first).toEqual([{ file: "the framework's steps (jobs)", text: '-- Jobs.\ncreate table a ();\n', id: undefined, after: undefined, framework: true }])
    expect(last).toMatchObject([{ file: "the framework's objects on the app's tables (computed)", id: 'change-1', after: { text: 'update a set b = 1;\n' }, framework: true }])
    expect(last[0]!.text).toContain("insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql) select 'change-1', null,")
  })

  it('records the whole change with the tables when it makes nothing on the app\'s tables, with the earlier changes it applies', () => {
    const { first, last } = frameworkEntries(steps({ tables: [{ name: 'auth', text: '-- Auth.\n' }], signed: [{ ...row, id: 'earlier', number: null }] }))
    expect(first).toMatchObject([{ id: 'change-1', after: { text: 'update a set b = 1;\n' } }])
    expect(first[0]!.text).toContain("select 'earlier', null,")
    expect(last).toEqual([])
  })
})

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
  const steps = (parts: Partial<FrameworkSteps>): FrameworkSteps => ({ tables: [], objects: [], breaks: [], checks: [], revived: [], next: undefined as never, record: { ...row, id: 'change-1', number: null }, ...parts })

  it("goes before the app's migrations with the tables, and after them with the objects and the row that records the change", () => {
    const { first, last } = frameworkEntries(steps({ tables: [{ name: 'auth', text: '-- Auth.\ncreate table a ();\n' }], objects: [{ name: 'computed', text: '-- Rollups.\ncreate trigger t;\n' }], after: 'update a set b = 1;\n' }))
    expect(first).toEqual([{ file: "the framework's steps (auth)", text: '-- Auth.\ncreate table a ();\n', id: undefined, after: undefined, framework: true }])
    expect(last).toHaveLength(1)
    expect(last[0]).toMatchObject({ file: "the framework's objects on the app's tables (computed)", id: 'change-1', after: { text: 'update a set b = 1;\n' }, framework: true })
    expect(last[0]!.text).toMatch(/^-- Rollups\.\ncreate trigger t;\n\ncreate schema if not exists migrations;/)
    expect(last[0]!.text).toContain("insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, decisions, additive, sql_hash, completed_at, after_sql) select 'change-1', null,")
  })

  it('records the change after the app\'s migrations when it makes nothing on their tables', () => {
    const { first, last } = frameworkEntries(steps({ tables: [{ name: 'jobs', text: '-- Jobs.\n' }] }))
    expect(first).toHaveLength(1)
    expect(last).toMatchObject([{ file: "the framework's record", id: 'change-1', after: undefined }])
  })
})

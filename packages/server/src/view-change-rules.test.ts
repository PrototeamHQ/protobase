import { describe, expect, it } from 'vitest'
import { f, resource, view, type FieldChangeRule } from '@protobase/schema'
import { checkChangeRules } from './view-change-rules'

const files = resource('files')
  .table('files')
  .fields({ id: f.integer().readOnly(), verdict: f.enum(['pending', 'approved', 'changes_requested']), review_note: f.text().optional(), name: f.text() })
  .primaryKey((r) => r.id)
const gos = resource('gos').table('gos').fields({ id: f.integer().readOnly(), undecided: f.integer() }).primaryKey((r) => r.id)
const models = { files: files.toModel(), gos: gos.toModel() }
const functions = new Set(['notify-author'])
const check = { models, functions, pages: new Set<string>(), createPages: new Set<string>() }

const withRule = (rule: FieldChangeRule, field: 'verdict' | 'name' = 'verdict') => view<typeof files>('files').fields((r) => ({ [field]: r[field].onChange([rule]) })).toModel()

describe('checkChangeRules', () => {
  it("takes a choice field's rule whose condition, fields and calls the app has", () => {
    const written = withRule({ label: 'Request changes', when: "verdict = 'changes_requested'", fields: ['review_note'], then: [{ call: 'notify-author', body: { id: '{{id}}', note: '{{review_note}}' } }] })
    expect(() => checkChangeRules([written], check)).not.toThrow()
  })

  it('refuses a rule on a field that is no choice, and one naming what the app does not have', () => {
    expect(() => checkChangeRules([withRule({ label: 'Rename' }, 'name')], check)).toThrow('View "files" field "name" onChange rule 1: "name" is text, but a change rule takes a choice field')
    expect(() => checkChangeRules([withRule({ label: 'Ask', fields: ['nope', 'id'] })], check)).toThrow(/fields: "nope" is no field of files[\s\S]*fields: "id" is read-only/)
    expect(() => checkChangeRules([withRule({ label: 'Tell', when: 'stage = 1', then: [{ call: 'missing' }] })], check)).toThrow(/unknown field "stage" on files[\s\S]*then: .*missing/)
  })

  it("reads the record page's own record of root as @root", () => {
    expect(() => checkChangeRules([withRule({ label: 'Approve the last', root: 'gos', when: "verdict = 'approved' AND @root.undecided = 1", confirm: 'This starts the go.' })], check)).not.toThrow()
    expect(() => checkChangeRules([withRule({ label: 'Approve the last', root: 'gos', when: '@root.left = 1' })], check)).toThrow(/"when" reads @root.left: .*left/)
    expect(() => checkChangeRules([withRule({ label: 'Approve the last', root: 'go', when: '@root.undecided = 1' })], check)).toThrow('root: unknown resource "go"')
  })

  it('refuses a go step to an address the app does not have', () => {
    expect(() => checkChangeRules([withRule({ label: 'Open', then: [{ go: { kind: 'list', resource: 'nope' } }] })], check)).toThrow(/then: step 1: go: .*nope/)
    expect(() => checkChangeRules([withRule({ label: 'Open', then: [{ go: { kind: 'list', resource: 'gos' } }] })], check)).not.toThrow()
  })

  it('refuses a condition that counts other records, which the change cannot read where the record is', () => {
    expect(() => checkChangeRules([withRule({ label: 'Busy', when: 'gos.count > 0' })], check)).toThrow('counts "gos"')
  })
})

import { describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import { actionWhenErrors, actionWhenFields } from './view-action-when'

const vms = resource('vms')
  .table('vms')
  .fields({ id: f.integer(), status: f.enum(['running', 'stopped']), host_id: f.relation('hosts') })
  .primaryKey((r) => r.id)

describe('action conditions', () => {
  it('names the fields a condition reads', () => {
    expect(actionWhenFields("status = 'running' AND host_id = 2")).toEqual(['status', 'host_id'])
    expect(actionWhenFields(undefined)).toEqual([])
    expect(actionWhenFields('status = ')).toEqual([])
  })

  it("accepts a condition on the record's own fields", () => {
    const model = view<typeof vms>('vms').actions((a) => [a.create('reboot', { resource: 'notes', values: {}, label: 'Reboot', when: "status = 'running'" })]).toModel()
    expect(actionWhenErrors(model, vms.toModel())).toEqual([])
  })

  it('refuses a condition through a relation, a count, a field the record lacks or one that does not parse', () => {
    const model = view<typeof vms>('vms')
      .actions((a) => [
        a.create('a', { resource: 'notes', values: {}, label: 'A', when: "host_id.name = 'x'" }),
        a.create('b', { resource: 'notes', values: {}, label: 'B', when: 'hosts.count > 1' }),
        a.create('c', { resource: 'notes', values: {}, label: 'C', when: 'state = 1' }),
        a.create('d', { resource: 'notes', values: {}, label: 'D', when: 'status = ' }),
      ])
      .toModel()
    const errors = actionWhenErrors(model, vms.toModel())
    expect(errors.slice(0, 3)).toEqual([
      `action "a": "when" names "host_id.name", but an action's condition reads only fields vms has`,
      `action "b": "when" names "hosts.count", but an action's condition reads only fields vms has`,
      `action "c": "when" names "state", but an action's condition reads only fields vms has`,
    ])
    expect(errors[3]).toMatch(/^action "d": "when" is not a valid condition: /)
  })

  it('takes a boolean field named alone and refuses another field named alone', () => {
    const flagged = resource('vms').table('vms').fields({ id: f.integer(), locked: f.boolean(), name: f.text() }).primaryKey((r) => r.id)
    const model = view<typeof flagged>('vms').actions((a) => [a.remove('unlock', { label: 'Unlock', when: 'locked' }), a.remove('lock', { label: 'Lock', when: 'NOT locked' }), a.remove('rename', { label: 'Rename', when: 'name' })]).toModel()
    expect(actionWhenErrors(model, flagged.toModel())).toEqual([`action "rename": "when" names "name" alone, which tests that it is true, but it is no boolean field: compare it, as name = '...', or test that it is set, as name:*`])
  })

  it('checks the options of a view written as data', () => {
    const model = { ...view<typeof vms>('vms').toModel(), actions: [{ name: 'x', label: 'X', bulk: false, run: { kind: 'delete' as const }, when: "status = 'running'", otherwise: 'disable' as const }] }
    expect(actionWhenErrors(model, vms.toModel())).toEqual(['action "x": a button disabled by "when" needs a "reason"'])
  })
})

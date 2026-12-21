import { describe, expect, it } from 'vitest'
import { Action, Page } from '@protobase/layout'
import { viewActions } from '@protobase/schema/internal'
import { placedActionNames, servedNoRecordActions } from './served-actions'

// A caller who sees only tasks, and may call no function
const access = { models: { tasks: { name: 'tasks', fields: {}, primaryKey: ['id'] } as never }, permissions: {}, actions: () => new Set<string>(), functions: () => false, reader: { roles: ['member'] } }

describe('the actions on no record a caller is served', () => {
  it('leave out a link or a go step to a resource the caller cannot see, and keep one to what they can', () => {
    const actions = [
      viewActions.link('audit', { label: 'Audit log', to: { kind: 'list', resource: 'audit_entries', filter: "severity = 'high'" } }),
      viewActions.flow('jump', { label: 'Jump', steps: [{ go: { kind: 'record', resource: 'audit_entries', key: '1' } }] }),
      viewActions.link('tasks', { label: 'Tasks', to: { kind: 'list', resource: 'tasks' } }),
    ]
    expect(servedNoRecordActions(actions, access, [], true).actions.map((action) => action.name)).toEqual(['tasks'])
  })
})

describe('placedActionNames', () => {
  it("names the actions a tree's Action blocks place on no record, not a resource's", () => {
    const tree = Page({ title: 'Ops', children: [Action({ name: 'wipe' }), Action({ name: 'pay', resource: 'invoices' } as never)] })
    expect([...placedActionNames(tree)]).toEqual(['wipe'])
  })
})

import { describe, expect, it } from 'vitest'
import { Match, Page, RecordCard, Show, Switch } from './blocks'
import { conditionFindings, conditionProblems } from './check-condition'
import { flowStepProblems } from './flow-steps'
import { ChoiceButton, FunctionData, Input } from './form-inputs'
import { FieldItems, RecordRepeater } from './list-blocks'
import { Form } from './page-form'
import { pageProblems } from './check-page'
import { evaluateCondition, parseCondition, type Condition } from './condition'
import { readerConditionValues } from './condition-reader'
import { Text } from './elements'
import type { LayoutNode } from './node'
import type { PageModel } from './page'
import { prunePage, type CallerAccess } from './prune-page'
import { readerOnlyHolds } from './reader-show'
import { field, model } from './testing/models'
import { renderText } from './text/render-text'
import { not, user } from './typed/record'

const parsed = (source: string): Condition => {
  const result = parseCondition(source)
  if (!result.ok) throw new Error(result.message)
  return result
}

const staff = { id: 'u-1', roles: ['staff'], organization_id: 4 }
const visitor = { roles: ['anonymous'] }

const holds = (source: string, reader: typeof staff | typeof visitor, record: Record<string, unknown> = {}) =>
  evaluateCondition(parsed(source), { ...record, ...readerConditionValues(reader) })

describe('@user in a condition', () => {
  it('names what the session says of the reader', () => {
    expect(parsed('@user.roles:"staff" AND assignee_id = @user.id').paths).toEqual(['@user.roles', 'assignee_id', '@user.id'])
  })

  it('asks whether the roles hold one', () => {
    expect(holds('@user.roles:"staff"', staff)).toBe(true)
    expect(holds('@user.roles:"admin"', staff)).toBe(false)
    expect(holds('NOT @user.roles:"staff"', visitor)).toBe(true)
    expect(holds('in(@user.roles, "admin", "staff")', staff)).toBe(true)
  })

  it('compares a field with the reader key or organization, on either side', () => {
    expect(holds('assignee_id = @user.id', staff, { assignee_id: 'u-1' })).toBe(true)
    expect(holds('assignee_id = @user.id', staff, { assignee_id: 'u-2' })).toBe(false)
    expect(holds('@user.id = "u-1"', staff)).toBe(true)
    expect(holds('organization_id = @user.organization_id', staff, { organization_id: 4 })).toBe(true)
  })

  it('holds a comparison with a value the session does not give for nobody, as a missing field', () => {
    expect(holds('assignee_id = @user.id', visitor, { assignee_id: 'u-1' })).toBe(false)
    expect(holds('assignee_id != @user.id', visitor, { assignee_id: 'u-1' })).toBe(false)
    expect(holds('@user.organization_id = 4', visitor)).toBe(false)
  })

  it('refuses a name the session does not give, and the roles where a value stands', () => {
    expect(parseCondition('@user.email = "a"')).toMatchObject({ ok: false, message: expect.stringContaining('@user.email is nothing the session says') })
    expect(parseCondition('role = @user.roles')).toMatchObject({ ok: false, message: expect.stringContaining('@user.roles cannot stand there') })
    expect(parseCondition('in(role, @user.roles)')).toMatchObject({ ok: false, message: expect.stringContaining('@user.roles cannot stand there') })
  })

  it('is no field the record must have, inside a record or outside one', () => {
    const tasks = model('tasks', [field('assignee_id', 'text')])
    expect(conditionProblems('assignee_id = @user.id', 'tasks', { tasks })).toEqual([])
    expect(conditionProblems('@user.roles:"staff"', undefined, { tasks })).toEqual([])
    expect(conditionFindings('@user.roles:"staff"', { models: { tasks }, scope: { stack: [] }, params: new Set() }).problems).toEqual([])
  })
})

describe('a scope path where a value is filled', () => {
  it('fills it after a `:`, as member_ids:@user.id, and among in()\'s values', () => {
    expect(holds('member_ids:@user.id', staff, { member_ids: ['u-1', 'u-2'] })).toBe(true)
    expect(holds('member_ids:@user.id', staff, { member_ids: ['u-2'] })).toBe(false)
    expect(evaluateCondition(parsed('in(brand, @root.last4)'), { brand: 'visa', '@root.last4': 'visa' })).toBe(true)
    expect(evaluateCondition(parsed('in(brand, @root.last4)'), { brand: 'visa' })).toBe(false)
  })

  it('refuses one compared with a bare name, a field of the record or a text, which the condition would read as text', () => {
    const tasks = model('tasks', [field('assignee_id', 'text')])
    const onTask = { models: { tasks }, scope: { stack: [{ resource: 'tasks' }] }, params: new Set<string>() } as unknown as Parameters<typeof conditionFindings>[1]
    expect(conditionFindings('@user.id = assignee_id', onTask).problems).toEqual(['"when" compares @user.id with the text "assignee_id", not the field assignee_id; write the field first, as assignee_id = @user.id, or quote the text, as @user.id = \'assignee_id\''])
    expect(conditionFindings('@user.id = desk', onTask).problems).toEqual(['"when" compares @user.id with "desk", which is no field; quote a text value, as @user.id = \'desk\''])
    expect(conditionFindings("@user.id = 'desk'", onTask).problems).toEqual([])
    expect(parseCondition('@user.id = "u-1"').ok).toBe(true)
  })

  it('gives its advice in the condition\'s own operator, and asks after null with :*', () => {
    const tasks = model('tasks', [field('assignee_id', 'text'), field('organization_id', 'integer')])
    const onTask = { models: { tasks }, scope: { stack: [{ resource: 'tasks' }] }, params: new Set<string>() } as unknown as Parameters<typeof conditionFindings>[1]
    expect(conditionFindings('@user.organization_id != organization_id', onTask).problems).toEqual(['"when" compares @user.organization_id with the text "organization_id", not the field organization_id; write the field first, as organization_id != @user.organization_id, or quote the text, as @user.organization_id != \'organization_id\''])
    expect(conditionFindings('@user.id > assignee_id', onTask).problems[0]).toContain('as assignee_id < @user.id')
    expect(conditionFindings('@user.organization_id != null', onTask).problems).toEqual(['"when" compares @user.organization_id with null, which is no value; ask whether it holds one with @user.organization_id:*'])
    expect(conditionFindings('@user.organization_id = null', onTask).problems[0]).toContain('with NOT @user.organization_id:*')
    expect(conditionFindings('@user.roles : staff', onTask).problems).toEqual(['"when" compares @user.roles with "staff", which is no field; quote a text value, as @user.roles : \'staff\''])
  })

  it('is refused wherever a condition is checked, not only in a tree', () => {
    const tasks = model('tasks', [field('assignee_id', 'text'), field('organizationId', 'integer')])
    expect(conditionProblems('@user.id = assignee_id', 'tasks', { tasks })).toEqual(['"when" compares @user.id with the text "assignee_id", not the field assignee_id; write the field first, as assignee_id = @user.id, or quote the text, as @user.id = \'assignee_id\''])
    expect(conditionProblems('@user.organization_id != organizationId', 'tasks', { tasks }, () => false, { own: true })[0]).toContain('write the field first, as organizationId != @user.organization_id')
    expect(conditionProblems("assignee_id = @user.id", 'tasks', { tasks })).toEqual([])
    expect(flowStepProblems([{ call: 'check', when: '@root.organizationId = assignee_id' }], tasks, [], () => true)[0]).toContain('write the field first, as assignee_id = @root.organizationId')
    // A flow reads nothing of the reader, so neither order would hold: it says that alone
    expect(flowStepProblems([{ call: 'check', when: '@user.id = assignee_id' }], tasks, [], () => true)).toEqual(['step 1: "when": "{{@user.id}}" reads what the session says of the reader, which a flow does not have'])
    const tree = Page({ title: 'x', children: RecordCard({ resource: 'tasks', recordKey: '1', children: Form({ call: 'move', submit: 'Move', submitDisabled: '@form.to = organizationId', children: Input({ name: 'to', label: 'To' }) }) }) })
    expect(pageProblems({ name: 'x', title: 'x', tree }, { models: { tasks }, actions: () => new Set() }).join('\n')).toContain('submitDisabled: "when" compares @form.to with the text "organizationId", not the field organizationId')
  })
})

describe('a scope path compared with a key of the row around it', () => {
  const plans = (disabled: string) => {
    const tree = Page({ title: 'Plans', children: Form({ submit: 'Choose', call: 'choose', children: [Input({ name: 'plan', label: 'Plan' }), FunctionData({ name: 'plans', function: 'plans', children: FieldItems({ source: 'plans', children: RecordRepeater({ children: ChoiceButton({ name: 'plan', value: '{{id}}', label: 'Choose', disabled }) }) }) })] }) })
    return pageProblems({ name: 'plans', title: 'Plans', tree }, { models: {}, actions: () => new Set() })
  }

  it('is told to go last, as the key would be read as text, and starts written so or quoted', () => {
    expect(plans('@form.plan = id').join('\n')).toContain('write the field first, as id = @form.plan')
    expect(plans('id = @form.plan')).toEqual([])
    expect(plans("@form.plan = 'free'")).toEqual([])
  })
})

describe('readerOnlyHolds', () => {
  it('decides a condition that reads only the reader', () => {
    expect(readerOnlyHolds('@user.roles:"staff"', staff)).toBe(true)
    expect(readerOnlyHolds('@user.roles:"admin" OR @user.id = "u-1"', staff)).toBe(true)
    expect(readerOnlyHolds('@user.roles:"admin"', staff)).toBe(false)
  })

  it('leaves to the page a condition that reads a record, a count or the time, and any without a reader', () => {
    expect(readerOnlyHolds('assignee_id = @user.id', staff)).toBeUndefined()
    expect(readerOnlyHolds('@user.roles:"admin" AND tasks.count > 0', staff)).toBeUndefined()
    expect(readerOnlyHolds('@user.roles:"admin" AND now() > "2020-01-01T00:00:00Z"', staff)).toBeUndefined()
    expect(readerOnlyHolds('@user.roles:"admin"', undefined)).toBeUndefined()
  })
})

describe('a Show on the reader in /meta', () => {
  const page = (show: ReturnType<typeof Show>): PageModel => ({ name: 'p', title: 'p', tree: Page({ title: 'p', children: show }) })
  const access = (reader: CallerAccess['reader']): CallerAccess => ({ models: {}, permissions: {}, actions: () => new Set(), reader })
  const shows = (result: PageModel | undefined) => (result?.tree.children ?? []).length

  it('is left out for a reader it fails for, so staff-only parts never reach anyone else', () => {
    const staffOnly = page(Show({ when: '@user.roles:"staff"', children: Text({ children: 'Staff tools' }) }))
    expect(shows(prunePage(staffOnly, [], access(staff)))).toBe(1)
    expect(shows(prunePage(staffOnly, [], access(visitor)))).toBe(0)
  })

  it('is kept with a fallback, which the page draws, without what it holds', () => {
    const withFallback = page(Show({ when: '@user.roles:"staff"', fallback: 'Ask a member of staff', children: Text({ children: 'Staff tools' }) }))
    const kept = prunePage(withFallback, [], access(visitor))?.tree.children[0] as LayoutNode
    expect(kept.fallback ?? kept.props.fallback).toBeDefined()
    expect(JSON.stringify(kept)).not.toContain('Staff tools')
    expect(JSON.stringify(prunePage(withFallback, [], access(staff)))).toContain('Staff tools')
    // One that holds for the reader goes without its fallback, which they never see
    expect(JSON.stringify(prunePage(withFallback, [], access(staff)))).not.toContain('Ask a member of staff')
  })

  it("decides a Switch's Matches on the reader, so a branch for others never reaches them", () => {
    const switched = page(Switch({ children: [Match({ when: '@user.roles:"staff"', children: 'Staff tools' }), Match({ when: '@user.roles:"anonymous" OR @user.roles:"staff"', children: 'For everyone' })] }))
    const forVisitor = JSON.stringify(prunePage(switched, [], access(visitor)))
    expect(forVisitor).not.toContain('Staff tools')
    expect(forVisitor).toContain('For everyone')
    const forStaff = JSON.stringify(prunePage(switched, [], access(staff)))
    expect(forStaff).toContain('Staff tools')
    expect(forStaff).not.toContain('For everyone')
    // Where a Match holds for the reader, the Switch's fallback never shows, so it is not sent
    const withFallback = page(Switch({ fallback: 'Nothing for you', children: [Match({ when: '@user.roles:"staff"', children: 'Staff tools' })] }))
    expect(JSON.stringify(prunePage(withFallback, [], access(staff)))).not.toContain('Nothing for you')
    expect(JSON.stringify(prunePage(withFallback, [], access(visitor)))).toContain('Nothing for you')
  })
})

describe('the text form of a Show on the reader', () => {
  const show = Show({ when: '@user.roles:"staff"', fallback: 'Not for you', children: Text({ children: 'Staff tools' }) })

  it('reads the branch the reader gets', () => {
    expect(renderText(show, { reader: staff })).toBe('Staff tools')
    expect(renderText(show, { reader: visitor })).toBe('Not for you')
  })

  it('reads as holding without a reader, as nothing says whether it holds', () => {
    expect(renderText(show)).toBe('Staff tools')
  })
})

describe('the builder', () => {
  it('writes @user as a value and asks the roles', () => {
    expect(String(user.id)).toBe('@user.id')
    expect(user.roles.contains('staff').text).toBe('@user.roles:"staff"')
    expect(not(user.roles.contains('staff')).text).toBe('NOT @user.roles:"staff"')
  })
})

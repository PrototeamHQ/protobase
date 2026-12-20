import { describe, expect, it } from 'vitest'
import { Page, Show } from './blocks'
import { pageProblems } from './check-page'
import { evaluateCondition, parseCondition } from './condition'
import { FunctionData } from './form-inputs'
import { FieldItems, RecordRepeater } from './list-blocks'
import { Text } from './elements'

const holds = (when: string, values: Record<string, unknown>) => {
  const condition = parseCondition(when)
  if (!condition.ok) throw new Error(condition.message)
  return evaluateCondition(condition, values)
}

describe('a path of the scope on the right of a comparison', () => {
  it('compares with the value it reads, as @user.id does', () => {
    expect(holds('id = @root.workspace_id', { id: 'w1', '@root.workspace_id': 'w1' })).toBe(true)
    expect(holds('id = @root.workspace_id', { id: 'w2', '@root.workspace_id': 'w1' })).toBe(false)
    expect(holds('@form.to != @form.from', { '@form.to': 'b', '@form.from': 'a' })).toBe(true)
  })

  it('holds for nobody while it reads nothing, and leaves a bare word on the right as text', () => {
    expect(holds('id = @root.workspace_id', { id: 'w1' })).toBe(false)
    expect(holds('status = open', { status: 'open' })).toBe(true)
  })

  it('is checked at startup as the left side is', () => {
    const tree = (when: string) => Page({ title: 'x', children: FunctionData({ name: 'workspaces', function: 'workspaces', children: FieldItems({ source: 'rows', children: RecordRepeater({ children: Show({ when, children: Text({ children: '{{name}}' }) }) }) }) }) })
    const problems = (when: string) => pageProblems({ name: 'x', title: 'x', tree: tree(when) }, { models: {}, actions: () => new Set(), functions: new Set(['workspaces']) })
    expect(problems('id = @params.workspace').join('\n')).toMatch(/@params.workspace/)
  })
})

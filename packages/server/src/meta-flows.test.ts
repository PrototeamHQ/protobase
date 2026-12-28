import { describe, expect, it } from 'vitest'
import { f, resource, view } from '@protobase/schema'
import { withServedFlows } from './meta-flows'

const files = resource('files')
  .table('files')
  .fields({ id: f.integer().readOnly(), verdict: f.enum(['pending', 'approved']) })
  .primaryKey((r) => r.id)
const model = files.toModel()
const ruled = view<typeof files>('files')
  .fields((r) => ({ verdict: r.verdict.onChange([{ label: 'Tell', then: [{ call: 'notify-author', body: { id: '{{id}}' } }] }, { label: 'Ask', confirm: 'Sure?' }]) }))
  .toModel()

describe('withServedFlows', () => {
  it('requires only unconditional calls whose target is the displayed key', () => {
    const targets = new Map(['send', 'sign', 'copy', 'archive'].map((action) => [action, { action, name: 'files', target: 'file' }]))
    const flow = view<typeof files>('files').actions((a) => [a.flow('publish', { label: 'Publish', steps: [
      { call: 'send', body: { file: '{{id}}' } },
      { call: 'sign', when: 'verdict = "approved"', body: { file: '{{id}}' } },
      { call: 'copy', body: { file: 2 } },
      { call: 'archive', body: { file: '{{verdict}}' } },
    ] })]).toModel()
    const [action] = withServedFlows(flow, model, [], () => true, targets).actions
    expect(action?.requiresActions).toEqual(['send'])
    expect(action?.run).toEqual(flow.actions[0]!.run)
  })

  it('recognizes the parts of a composite key in order', () => {
    const targets = new Map([['send', { action: 'send', name: 'files', target: 'key' }]])
    const required = (key: string[]) => {
      const flow = view<typeof files>('files').actions((a) => [a.flow('publish', { label: 'Publish', steps: [{ call: 'send', body: { key } }] })]).toModel()
      return withServedFlows(flow, { ...model, primaryKey: ['verdict', 'id'] }, [], () => true, targets).actions[0]?.requiresActions
    }
    expect(required(['{{verdict}}', '{{id}}'])).toEqual(['send'])
    expect(required(['{{id}}', '{{verdict}}'])).toBeUndefined()
  })

  it("keeps a field's change rule only while the caller may call what its then calls", () => {
    const labels = (functions: (name: string) => boolean) => withServedFlows(ruled, model, [], functions).fields.verdict?.onChange?.map((rule) => rule.label)
    expect(labels(() => true)).toEqual(['Tell', 'Ask'])
    expect(labels(() => false)).toEqual(['Ask'])
  })
})

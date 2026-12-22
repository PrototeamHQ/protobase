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
  it("keeps a field's change rule only while the caller may call what its then calls", () => {
    const labels = (functions: (name: string) => boolean) => withServedFlows(ruled, model, [], functions).fields.verdict?.onChange?.map((rule) => rule.label)
    expect(labels(() => true)).toEqual(['Tell', 'Ask'])
    expect(labels(() => false)).toEqual(['Ask'])
  })
})

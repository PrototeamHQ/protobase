import { defaultListPage } from '@protobase/layout'
import type { BlockElementModel, ViewModel } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { withDefaultListPages } from './view-list-pages'

const view = (listPage?: BlockElementModel): ViewModel => ({ resource: 'tasks', fields: {}, filters: [], layout: [], actions: [], ...(listPage && { listPage }) })
const own: BlockElementModel = { type: 'ListPage', props: {}, children: [{ type: 'ListDisplay', props: {}, children: [] }] }

describe('withDefaultListPages', () => {
  it('gives a view without a list page the default one', () => {
    expect(withDefaultListPages([view()])[0]!.listPage).toEqual(defaultListPage())
  })

  it("draws the default inside an empty root, keeping the root's classes", () => {
    expect(withDefaultListPages([view({ type: 'ListPage', props: { className: 'gap-6' }, children: [] })])[0]!.listPage).toEqual({ ...defaultListPage(), props: { className: 'gap-6' } })
  })

  it('keeps a list page of its own', () => {
    expect(withDefaultListPages([view(own)])[0]!.listPage).toBe(own)
  })
})

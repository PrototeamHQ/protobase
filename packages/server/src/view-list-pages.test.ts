import { defaultListPage } from '@protobase/layout'
import type { BlockElementModel, ViewModel } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { checkListPages, withDefaultListPages } from './view-list-pages'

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

describe('checkListPages', () => {
  it('passes the default page and a page of its own', () => {
    expect(() => checkListPages(withDefaultListPages([view(), view(own)]))).not.toThrow()
  })

  it('names the view and the problem of a page that does not fit', () => {
    const wrong: BlockElementModel = { type: 'ListPage', props: {}, children: [{ type: 'Stat', props: { label: 'Open' }, children: [] }] }
    expect(() => checkListPages([view(wrong)])).toThrow('View "tasks" listPage: <ListPage> › <Stat>: <Stat> cannot sit in a list page')
  })
})

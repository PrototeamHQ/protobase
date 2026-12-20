import { defaultListPage } from '@protobase/layout'
import type { BlockElementModel, ViewModel } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { checkListPages } from './view-list-pages'

const view = (listPage?: BlockElementModel): ViewModel => ({ resource: 'tasks', fields: {}, filters: [], layout: [], actions: [], ...(listPage && { listPage }) })
const own: BlockElementModel = { type: 'ListPage', props: {}, children: [{ type: 'ListDisplay', props: {}, children: [] }] }

describe('checkListPages', () => {
  it('passes the default page and a page of its own', () => {
    expect(() => checkListPages([view(), view({ ...(defaultListPage() as BlockElementModel) }), view(own)])).not.toThrow()
  })

  it('names the view and the problem of a page that does not fit', () => {
    const wrong: BlockElementModel = { type: 'ListPage', props: {}, children: [{ type: 'Stat', props: { label: 'Open' }, children: [] }] }
    expect(() => checkListPages([view(wrong)])).toThrow('View "tasks" listPage: <ListPage> › <Stat>: <Stat> cannot sit in a list page')
  })
})
import { describe, expect, it } from 'vitest'
import { Refresh } from './refresh'
import { RecordColumns, RecordMain, RecordNotices, RecordPage, RecordSidebar, RecordTitle, SaveControls } from './record-page-blocks'
import { recordPageForCaller, recordPageRefreshProblems } from './record-page-refresh'
import { recordPageProblems } from './record-page-tree'
import { models } from './testing/models'

const page = (when?: string) =>
  RecordPage({ children: [RecordTitle({}), Refresh({ every: 5, ...(when !== undefined && { when }), children: RecordColumns({ children: [RecordMain({}), RecordSidebar({})] }) })] })

describe('a Refresh in a record page', () => {
  it('may hold its blocks', () => {
    // A page arranged by hand holds its save blocks, as any does
    const saving = RecordPage({ children: [RecordTitle({}), RecordNotices({}), Refresh({ every: 5, when: "status = 'active'", children: RecordColumns({ children: [RecordMain({}), RecordSidebar({ children: SaveControls({}) })] }) })] })
    expect(recordPageProblems(saving)).toEqual([])
  })

  it("has a condition on the page's record", () => {
    expect(recordPageRefreshProblems(page("status = 'active'"), 'subscriptions', models)).toEqual([])
    expect(recordPageRefreshProblems(page(), 'subscriptions', models)).toEqual([])
    expect(recordPageRefreshProblems(page('nope = 1'), 'subscriptions', models)).toEqual(['<RecordPage> › <Refresh>: unknown field "nope" on subscriptions'])
  })

  it('gives way to what it holds for a caller who cannot read its condition', () => {
    const { status: _hidden, ...fields } = models.subscriptions!.fields
    const without = { ...models, subscriptions: { ...models.subscriptions!, fields } }
    expect(recordPageForCaller(page("status = 'active'"), 'subscriptions', models)).toEqual(page("status = 'active'"))
    expect(recordPageForCaller(page("status = 'active'"), 'subscriptions', without)).toEqual(RecordPage({ children: [RecordTitle({}), RecordColumns({ children: [RecordMain({}), RecordSidebar({})] })] }))
    expect(recordPageForCaller(page(), 'subscriptions', without)).toEqual(page())
  })

  it('reads its until as it reads its when, so a caller who cannot read it gets what it holds, not a blank page', () => {
    const until = RecordPage({ children: [RecordTitle({}), Refresh({ every: 5, until: "status = 'canceled'", children: RecordColumns({ children: [RecordMain({}), RecordSidebar({})] }) })] })
    const { status: _hidden, ...fields } = models.subscriptions!.fields
    const without = { ...models, subscriptions: { ...models.subscriptions!, fields } }
    expect(recordPageForCaller(until, 'subscriptions', without)).toEqual(RecordPage({ children: [RecordTitle({}), RecordColumns({ children: [RecordMain({}), RecordSidebar({})] })] }))
    const wrong = RecordPage({ children: [Refresh({ every: 5, until: 'nope = 1', children: RecordColumns({ children: [RecordMain({}), RecordSidebar({})] }) })] })
    expect(recordPageRefreshProblems(wrong, 'subscriptions', models)).toEqual(['<RecordPage> › <Refresh>: unknown field "nope" on subscriptions'])
  })
})

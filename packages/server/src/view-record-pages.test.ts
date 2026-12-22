import { defaultRecordPage, RecordColumns, RecordMain, RecordNotices, RecordPage, Refresh, SaveControls } from '@protobase/layout'
import { f, resource, type BlockElementModel, type ViewModel } from '@protobase/schema'
import { describe, expect, it } from 'vitest'
import { checkRecordPages, withDefaultRecordPages } from './view-record-pages'

const view = (recordPage?: BlockElementModel): ViewModel => ({ resource: 'tasks', fields: {}, filters: [], layout: [], actions: [], ...(recordPage && { recordPage }) })

describe('withDefaultRecordPages', () => {
  it('gives a view without a record page the default one', () => {
    expect(withDefaultRecordPages([view()])[0]!.recordPage).toEqual(defaultRecordPage())
  })

  it('keeps a record page of its own', () => {
    const own: BlockElementModel = { type: 'RecordPage', props: {}, children: [{ type: 'RecordTitle', props: {}, children: [] }] }
    expect(withDefaultRecordPages([view(own)])[0]!.recordPage).toBe(own)
  })
})

describe('checkRecordPages', () => {
  const tasks = resource('tasks').table('tasks').fields({ id: f.integer(), status: f.text() }).primaryKey((r) => r.id).toModel()
  // Arranged by hand, it holds its save blocks, as every record page does
  const following = (when: string) => RecordPage({ children: [RecordNotices({}), Refresh({ every: 5, when, children: RecordColumns({ children: [RecordMain({}), SaveControls({})] }) })] }) as unknown as BlockElementModel

  it("takes a Refresh around the page's blocks with a condition on the record", () => {
    expect(() => checkRecordPages([view(following("status = 'building'"))], { models: { tasks }, actions: () => new Set() })).not.toThrow()
  })

  it('refuses a condition on a field the record does not have', () => {
    expect(() => checkRecordPages([view(following('stage = 1'))], { models: { tasks }, actions: () => new Set() })).toThrow('View "tasks" recordPage: <RecordPage> › <Refresh>: unknown field "stage" on tasks')
  })
})

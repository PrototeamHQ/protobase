import { describe, expect, it } from 'vitest'
import { Page } from './blocks'
import { structureProblems } from './check-structure'
import { defaultRecordPage } from './default-record-page'
import { RecordActions } from './record-page-blocks'

const types = (node: ReturnType<typeof defaultRecordPage>): unknown => (node.children.length === 0 ? node.type : { [node.type]: node.children.map((child) => (typeof child === 'string' ? child : types(child))) })

describe('defaultRecordPage', () => {
  it('draws the title, the notices, and the main column beside the sidebar', () => {
    expect(types(defaultRecordPage())).toEqual({
      RecordPage: ['RecordTitle', 'RecordNotices', { RecordColumns: ['RecordMain', { RecordSidebar: ['SaveControls', 'RecordActions', 'RecordSummary', 'Timestamps', 'IncomingRecords'] }] }],
    })
  })

  it("refuses a record page's blocks in a page's tree", () => {
    expect(structureProblems(Page({ title: 'Home', children: RecordActions({}) }))).toEqual(["<Page> › <RecordActions>: <RecordActions> draws only in a record page's tree"])
  })
})

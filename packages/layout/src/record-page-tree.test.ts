import { describe, expect, it } from 'vitest'
import { Box, Row } from './elements'
import { RecordActions, RecordColumns, RecordMain, RecordNotices, RecordPage, RecordSidebar, RecordTitle, SaveControls } from './record-page-blocks'
import { recordPageProblems } from './record-page-tree'
import { defaultRecordPage } from './default-record-page'

describe('recordPageProblems', () => {
  it('takes the default page, and the record blocks rearranged', () => {
    expect(recordPageProblems(defaultRecordPage())).toEqual([])
    expect(recordPageProblems(RecordPage({ children: [Row({ children: [RecordTitle({}), RecordActions({})] }), RecordNotices({}), RecordColumns({ children: [RecordSidebar({ children: SaveControls({}) }), RecordMain({})] })] }))).toEqual([])
  })

  it('needs a page arranged by hand to keep its Save controls and notices, which an edit is saved and said through', () => {
    expect(recordPageProblems(RecordPage({ children: [RecordTitle({}), RecordMain({}), RecordActions({})] }))).toEqual([
      '<RecordPage>: a record page holds a SaveControls, which saves the record while it is edited',
      '<RecordPage>: a record page holds a RecordNotices, which says a kept draft and a refused save',
    ])
  })

  it('needs a RecordPage root and one RecordMain, emptied of its items', () => {
    expect(recordPageProblems(Box({ children: RecordMain({}) }))).toEqual(['the root element is <Box>, it must be <RecordPage>'])
    expect(recordPageProblems(RecordPage({ children: [RecordNotices({}), RecordMain({}), RecordMain({ children: Box({}) }), SaveControls({})] }))).toEqual([
      '<RecordPage> › <RecordMain>: a record page has one RecordMain',
      "<RecordPage> › <RecordMain>: a RecordMain holds the record's items as their own blocks, such as RecordSection and Related; a named tree cannot stand for one",
    ])
  })
})

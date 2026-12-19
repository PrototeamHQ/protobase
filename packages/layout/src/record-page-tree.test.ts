import { describe, expect, it } from 'vitest'
import { Box, Row } from './elements'
import { RecordActions, RecordColumns, RecordMain, RecordPage, RecordSidebar, RecordTitle } from './record-page-blocks'
import { recordPageProblems } from './record-page-tree'
import { defaultRecordPage } from './default-record-page'

describe('recordPageProblems', () => {
  it('takes the default page, and the record blocks rearranged', () => {
    expect(recordPageProblems(defaultRecordPage())).toEqual([])
    expect(recordPageProblems(RecordPage({ children: [Row({ children: [RecordTitle({}), RecordActions({})] }), RecordColumns({ children: [RecordSidebar({}), RecordMain({})] })] }))).toEqual([])
  })

  it('needs a RecordPage root and one RecordMain, emptied of its items', () => {
    expect(recordPageProblems(Box({ children: RecordMain({}) }))).toEqual(['the root element is <Box>, it must be <RecordPage>'])
    expect(recordPageProblems(RecordPage({ children: [RecordMain({}), RecordMain({ children: Box({}) })] }))).toEqual([
      '<RecordPage> › <RecordMain>: a record page has one RecordMain',
      "<RecordPage> › <RecordMain>: a RecordMain holds the record's items as their own blocks, such as RecordSection and Related; a named tree cannot stand for one",
    ])
  })
})

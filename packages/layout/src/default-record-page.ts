import { IncomingRecords, RecordActions, RecordColumns, RecordMain, RecordNotices, RecordPage, RecordSidebar, RecordSummary, RecordTitle, SaveControls, Timestamps } from './record-page-blocks'
import type { LayoutNode } from './node'

/**
 * A record page as Protobase draws it by default: the title, the form's notices, then the main column of the view's
 * record items beside the sidebar of Save, the actions, the Summary, the timestamps and the records pointing at this
 * one. Each block draws what the view declares, so one tree serves every view. The server serves it in `/meta` for a
 * view without a record page of its own, and an app starts from it to write one.
 */
export const defaultRecordPage = (): LayoutNode =>
  RecordPage({
    children: [
      RecordTitle({}),
      RecordNotices({}),
      RecordColumns({ children: [RecordMain({}), RecordSidebar({ children: [SaveControls({}), RecordActions({}), RecordSummary({}), Timestamps({}), IncomingRecords({})] })] }),
    ],
  })

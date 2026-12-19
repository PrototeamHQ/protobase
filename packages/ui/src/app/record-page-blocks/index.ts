import { RecordColumnsBlock, RecordMainBlock, RecordPageBlock, RecordSidebarBlock } from './record-frame-blocks'
import { IncomingRecordsBlock, RecordActionsBlock, RecordNoticesBlock, RecordSummaryBlock, RecordTitleBlock, SaveControlsBlock, TimestampsBlock } from './record-parts-blocks'

/** The record page's blocks by their type, which draw from the record page around them. */
export const recordPageBlocks = {
  RecordPage: RecordPageBlock,
  RecordTitle: RecordTitleBlock,
  RecordNotices: RecordNoticesBlock,
  RecordColumns: RecordColumnsBlock,
  RecordMain: RecordMainBlock,
  RecordSidebar: RecordSidebarBlock,
  SaveControls: SaveControlsBlock,
  RecordActions: RecordActionsBlock,
  RecordSummary: RecordSummaryBlock,
  Timestamps: TimestampsBlock,
  IncomingRecords: IncomingRecordsBlock,
}

/** The record page's blocks that put their classes on an element of their own. */
export const recordPageBlocksWithClasses = ['RecordPage', 'RecordColumns', 'RecordMain', 'RecordSidebar']

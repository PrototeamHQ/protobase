import type { BlockProps } from '../pages/blocks/block-props'
import { useRecordPageParts } from './record-page-context'

// The record page's blocks that draw one part of it each, where the tree places them.

export const RecordTitleBlock = (_: BlockProps) => useRecordPageParts().title

export const RecordNoticesBlock = (_: BlockProps) => useRecordPageParts().notices

/** Save and Cancel, on a wider screen; a phone has them in the bar under the record. */
export const SaveControlsBlock = (_: BlockProps) => {
  const { formControls } = useRecordPageParts()
  return formControls && <div className="hidden flex-col items-center gap-2 md:flex">{formControls}</div>
}

export const RecordActionsBlock = (_: BlockProps) => useRecordPageParts().actions

export const RecordSummaryBlock = (_: BlockProps) => useRecordPageParts().summary

export const TimestampsBlock = (_: BlockProps) => useRecordPageParts().timestamps

export const IncomingRecordsBlock = (_: BlockProps) => useRecordPageParts().incoming

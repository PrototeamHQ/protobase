import type { BlockElementModel } from '@protobase/schema'
import { FullArea } from '../full-area-record'
import { RecordBlocks } from '../pages/record-blocks'
import type { LayoutRecord } from '../pages/record-scope'
import { FrameFillContext } from './frame-fill'

/**
 * A record page that is a frame of the record (`.record({ frame })`): the frame fills the content area beside the
 * sidebar, which does not scroll while it shows, with the record around it; its fallback draws where it does not run.
 */
export const FrameRecordPage = ({ page, scope }: { page: { tree: BlockElementModel; reads?: unknown }; scope: LayoutRecord }) => (
  <FullArea>
    <FrameFillContext.Provider value>
      <RecordBlocks item={{ kind: 'blocks', tree: page.tree, ...(page.reads !== undefined && { reads: page.reads }) }} scope={scope} />
    </FrameFillContext.Provider>
  </FullArea>
)

import type { ResourceModel } from '@protobase/schema'
import type { FrameRecord } from '@protobase/frame/protocol'
import { recordId } from '../../live/model-helpers'
import type { LayoutRecord } from '../pages/record-scope'

/** A record as a frame gets it: its key as the address carries it, and its fields. */
export const frameRecord = (model: ResourceModel, record: Record<string, unknown>): FrameRecord => ({ key: recordId(model, record), record })

/** The row of `rows` whose key is `key`, as the record an action of the frame runs on. */
export const rowRecord = (model: ResourceModel, rows: readonly Record<string, unknown>[], key: string): LayoutRecord | undefined => {
  const row = rows.find((each) => recordId(model, each) === key)
  return row && { model, record: row, key }
}

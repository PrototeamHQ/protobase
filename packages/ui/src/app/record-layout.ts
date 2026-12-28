import type { ResourceModel, ViewModel } from '@protobase/schema'
import { recordLayoutItems } from '@protobase/schema/internal'
import { text } from './record-messages'

/** The localized record layout for the form or read view. */
export const layoutFor = (model: ResourceModel, view: ViewModel | undefined, read: boolean) => recordLayoutItems(model, view, read, text)

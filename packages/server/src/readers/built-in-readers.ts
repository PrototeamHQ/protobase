import type { FieldModel, ReaderDefinition, ViewModel } from '@protobase/schema'
import { memberNamesField, memberNamesReader } from './member-names-reader'

/** A reader field the framework adds to a resource: its model and its code. */
export type BuiltInReader = { model: FieldModel; definition: ReaderDefinition }

/**
 * The reader fields the views ask the framework for, by resource and then by name: the members title of a conversation
 * page with `members`, or of `.titleFrom('members', ...)`. Two views asking for the same one share it.
 */
export const builtInReaders = (views: readonly ViewModel[]) => {
  const readers: Record<string, Record<string, BuiltInReader>> = {}
  for (const view of views) {
    const from = view.titleFrom
    if (!from || !('reader' in from) || from.members === undefined) continue
    readers[view.resource] = { ...readers[view.resource], [from.reader]: { model: memberNamesField(from.reader, from.members), definition: memberNamesReader(from.members) } }
  }
  return readers
}

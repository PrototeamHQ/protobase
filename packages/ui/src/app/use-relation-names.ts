import type { ResourceModel, ViewModel } from '@protobase/schema'
import { labelFieldOf } from '../live/model-helpers'
import { useRecordTitle } from './titles/record-titles'

/**
 * How records a relation may point at are named: the fields their names are read from, the key first, and the name of
 * one, which a view that derives its titles makes for the reader.
 */
export const useRelationNames = (target: ResourceModel, view: ViewModel | undefined) => {
  const titleOf = useRecordTitle()
  const keyField = target.primaryKey[0]!
  const labelField = labelFieldOf(target, view)
  const titleFields = [keyField, labelField, ...(view?.titleFrom?.fields ?? [])]
  const nameOf = (item: Record<string, unknown>) => (view?.titleFrom ? titleOf(target, view, item, String(item[keyField])) : String(item[labelField]))
  return { keyField, labelField, titleFields, nameOf }
}

import type { FieldModel, ResourceModel } from '@protobase/schema'
import { useList } from '../../data/use-list'
import type { ViewedFile } from './file-viewer'
import { nearestFirst, siblingFiles, siblingFilter, siblingStepFields } from './sibling-files'

// One page of siblings: a viewer's references are a handful of files, so a fixed limit is plain and cheap.
const siblingLimit = 100

// A file field with the type and size fields its files are described by, those the caller may read.
const fileFieldsOf = (model: ResourceModel, field: FieldModel) =>
  field.type === 'file' ? [field.name, ...[field.file?.typeField, field.file?.sizeField].filter((name): name is string => name !== undefined && Object.hasOwn(model.fields, name))] : []

/**
 * The siblings of `file` in `record`: the record's other files and those of the records of its resource that point at
 * the same records, or with `declared`, the field hint's `siblings`, that share any of those relations, nearest first
 * (`siblingFilter`), read in one list call. `ready` is false until that call has answered.
 */
export const useSiblingFiles = (model: ResourceModel, record: Record<string, unknown>, file: ViewedFile, declared?: readonly string[]) => {
  const filter = siblingFilter(model, record, declared)
  const fields = [...new Set([...model.primaryKey, ...siblingStepFields(model, record, declared), ...Object.values(model.fields).flatMap((field) => fileFieldsOf(model, field))])]
  const list = useList(model.name, { filter, pageSize: siblingLimit, fields, enabled: filter !== undefined })
  const records = filter === undefined ? [record] : nearestFirst(model, record, list.items, declared)
  return { siblings: siblingFiles(model, records, file), ready: filter === undefined || !list.isPending }
}

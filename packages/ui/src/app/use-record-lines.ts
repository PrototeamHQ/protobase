import { useMemo } from 'react'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { isLineField, layoutItems } from '@protobase/schema/internal'
import { listColumnNames } from '../live/columns-from-model'
import { listLabels } from '../live/relation-labels'
import { keyValue } from './create/create-values'
import { useAdminMeta } from './meta-gate'
import { useLines } from './use-lines'
import { useLinesDraft } from './use-lines-draft'

/**
 * The record's lines, as its view declares them with `l.related(..., { lines: true })`: the section, the lines'
 * resource, the relation that points at the record and the field that orders them.
 */
export const findLinesResource = (resources: Record<string, ResourceModel>, view: ViewModel | undefined) => {
  const item = layoutItems(view?.layout ?? []).find((each) => each.kind === 'related' && each.lines !== undefined)
  if (item?.kind !== 'related') return
  const model = resources[item.resource]
  const link = model?.fields[item.field]
  const position = model?.position?.field
  if (!model || !link || !position || model.position?.within !== item.field) return
  return { item, model, link, position }
}

/** The lines' columns: the list columns of their view, or its first fields, that a line takes an answer for, without its `details`. */
export const lineColumnNames = (lines: ResourceModel, view: ViewModel | undefined, link: string, details: readonly string[] = []) =>
  listColumnNames(lines, view).filter((name) => isLineField(lines, link, name) && !details.includes(name))

/** The fields behind each line's Details, as the section names them, that a line takes an answer for. */
export const lineDetailNames = ({ item, model, link }: Pick<NonNullable<ReturnType<typeof findLinesResource>>, 'item' | 'model' | 'link'>) =>
  typeof item.lines === 'object' ? item.lines.details.filter((name) => isLineField(model, link.name, name)) : []

/** The record's lines when its view declares them: the section, the resource, its columns, the fields behind each line's Details, the lines as stored and the changes made to them. */
export const useRecordLines = (parent: ResourceModel, parentKey: string) => {
  const { resources, views } = useAdminMeta()
  const found = useMemo(() => findLinesResource(resources, views[parent.name]), [resources, views, parent])
  const model = found?.model
  const details = found ? lineDetailNames(found) : []
  const columns = found ? lineColumnNames(found.model, views[found.model.name], found.link.name, details) : []
  const data = useLines(model, found?.link, found?.position, parentKey, model ? listLabels(resources, views, model, [...columns, ...details]) : undefined)
  const target = useMemo(() => (found ? { model: found.model, position: found.position, link: { field: found.link.name, value: keyValue(parent, parentKey) } } : undefined), [found, parent, parentKey])
  const draft = useLinesDraft(target, data.items)
  return { item: found?.item, model, columns, details, data, draft }
}

export type RecordLinesData = ReturnType<typeof useRecordLines>

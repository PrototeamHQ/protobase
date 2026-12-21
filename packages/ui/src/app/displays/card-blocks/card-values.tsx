import type { ReactNode } from 'react'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { displayValue } from '../../../live/display-value'
import { jsonSummary } from '../../../live/json-summary'
import { linkTextOf } from '../../../live/link-text'
import { humanize } from '../../../live/naming'
import { htmlExcerpt } from '../../../html/html-text'
import { isHtml } from '../../../html/html-hint'
import { markdownExcerpt } from '../../../markdown/markdown-excerpt'
import { isMarkdown } from '../../../markdown/markdown-hint'
import { shownWidget } from '../../field-types/shown-widget'
import { WidgetPart } from '../../field-types/widget-part'
import { useAdminMeta } from '../../meta-gate'
import { useProjectUi } from '../../pages/project-ui'
import { RelationTitleText } from '../../titles/relation-title-text'
import type { ListDisplayRow } from '../list-displays'

/**
 * How a card shows its record's fields, inside the card's own link: `text`, a value on one line, a relation as the name
 * of its record, markdown and HTML as their text, JSON as its summary and a url as its link text; `shown`, that or the
 * display of the field type the view picks; `label`, a field's label; and `widget`, whether a field type draws it.
 */
export const useCardValues = (model: ResourceModel, view: ViewModel | undefined, row: ListDisplayRow) => {
  const { resources, views } = useAdminMeta()
  const { fields: fieldTypes } = useProjectUi()
  const text = (name: string): ReactNode => {
    const field = model.fields[name]
    if (!field) return ''
    const value = row.record[name]
    // A relation to a resource whose view derives its titles names its record for the reader
    const target = field.type === 'relation' && field.relation ? resources[field.relation.resource] : undefined
    if (target && views[target.name]?.titleFrom && value != null) return <RelationTitleText target={target} id={String(value)} />
    // Markdown reads as its text on a card's one-line parts
    if (row.labels[name] === undefined && isMarkdown(field, view?.fields[name]) && typeof value === 'string' && value !== '') return markdownExcerpt(value)
    // HTML reads as its text without tags on all of a card's parts, as its links cannot sit inside the card's own
    if (row.labels[name] === undefined && isHtml(field, view?.fields[name]) && typeof value === 'string' && value !== '') return htmlExcerpt(value)
    // JSON reads as its summary there, as in a table cell
    if (field.type === 'json' && value != null) return jsonSummary(value)
    // A url reads as its link text, when the view gives one, as the address alone says little
    if (view?.fields[name]?.format === 'url' && typeof value === 'string' && value !== '') return linkTextOf(model, view, name, row.record) ?? value
    return row.labels[name] ?? displayValue(field, value, view?.fields[name])
  }
  const widget = (name: string) => {
    const field = model.fields[name]
    return field ? shownWidget(fieldTypes, field, view?.fields[name]) : undefined
  }
  const shown = (name: string): ReactNode => {
    const field = model.fields[name]
    const part = widget(name)
    return field && part ? <WidgetPart shown={part} part="display" field={field} value={row.record[name]} fallback={text(name)} /> : text(name)
  }
  const label = (name: string) => view?.fields[name]?.label ?? humanize(name)
  return { text, shown, label, widget }
}

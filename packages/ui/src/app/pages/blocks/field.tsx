import { isEmptyFieldValue, type FieldProps } from '@protobase/layout'
import { humanize } from '../../../live/naming'
import { Skeleton } from '../../../primitives/skeleton'
import { useAdminMeta } from '../../meta-gate'
import { FieldValue } from '../field-value'
import { useInSidebarRow } from '../in-sidebar-row'
import { RowValue } from '../row-value'
import { useScopedPathValue } from '../use-path-value'
import { cn } from '../../../lib/cn'
import { plainText } from './plain-value'
import { propsOf, type BlockProps } from './block-props'

/** The view's label for the field at the end of the path, else the path in words: `companyId.city` is "Company city". */
export const fieldLabel = (path: string, viewLabel: string | undefined) => {
  if (viewLabel) return viewLabel
  const words = path.split('.').map((part) => humanize(part).toLowerCase()).join(' ')
  return words[0]!.toUpperCase() + words.slice(1)
}

/** A label over a value of the record around it; `label={false}` shows the value alone, as a sidebar row always does. */
export const FieldBlock = ({ node, className }: BlockProps) => {
  const { source, label, format, emptyText } = propsOf<FieldProps>(node)
  const { views } = useAdminMeta()
  const value = useScopedPathValue(source)
  const inRow = useInSidebarRow()
  if (value.state === 'missing') return null
  // A row reads only its record's own fields, which are ready with it
  if (inRow) return value.state === 'ready' ? <span className={cn('flex min-w-0 items-center', className)}><RowValue model={value.model} field={value.field} value={value.value} format={format} /></span> : null
  // An empty value reads as `emptyText` when the layout gives one, as the inline field components do
  const empty = emptyText !== undefined && (value.state === 'plain' || value.state === 'ready') && isEmptyFieldValue('TextField', value.value)
  const shown =
    value.state === 'loading' ? (
      <Skeleton className="h-4 w-24" />
    ) : empty ? (
      <span className="text-muted-foreground">{emptyText}</span>
    ) : value.state === 'plain' ? (
      plainText(value.value)
    ) : (
      <FieldValue model={value.model} field={value.field} value={value.value} format={format} relationLabel={value.label} />
    )
  const lines = value.state === 'plain' && typeof value.value === 'string' && value.value.includes('\n')
  if (label === false) return <div className={className}>{shown}</div>
  const text = label ?? fieldLabel(source, value.state === 'ready' ? views[value.model.name]?.fields[value.field.name]?.label : undefined)
  return (
    <div className={cn('min-w-0', className)}>
      <div className="text-body text-muted-foreground">{text}</div>
      {/* A text of several lines, such as a message a function answered, shows whole, line by line */}
      <div className={cn('mt-0.5', lines ? 'whitespace-pre-line break-words' : 'truncate')}>{shown}</div>
    </div>
  )
}

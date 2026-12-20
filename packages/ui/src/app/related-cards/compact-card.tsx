import type { RowButtonModel, ViewModel } from '@protobase/schema'
import { recordKey } from '../../live/model-helpers'
import { cn } from '../../lib/cn'
import { ActionButton } from '../pages/blocks/action-button'
import { RecordScope, type LayoutRecord } from '../pages/record-scope'
import { useRecordTitle } from '../titles/record-titles'
import { useAdminMeta } from '../meta-gate'
import { RowButtonLink } from '../row-button/row-button-link'
import { AppLink } from '../use-app-address'
import { RelatedField } from './related-field'
import { ToneEdge } from './tone-edge'

type CompactCardProps = {
  scope: LayoutRecord
  view: ViewModel | undefined
  /** The values on the second line, inline without labels. */
  fields: string[]
  /** The date or timestamp field beside the title. */
  time?: string
  /** The enum field whose value colours the card's left edge. */
  tone?: string
  actions: string[]
  button?: RowButtonModel
  /** Hears an action that ran on the card, by its label, with the card's title. */
  onActed?: (action: string, title: string) => void
}

/**
 * A related record as a card of one or two lines: its title linking to its page and its `time` on the first, its
 * `fields` inline without labels, a dot between them, on the second, and its buttons beside both, or beside the second
 * where the card is narrow, as on a phone; its `tone` field colours its left edge.
 */
export const CompactCard = ({ scope, view, fields, time, tone, actions, button, onActed }: CompactCardProps) => {
  const titleOf = useRecordTitle()
  const { resources } = useAdminMeta()
  const title = titleOf(scope.model, view, scope.record, scope.key)
  const buttons = actions.length > 0 || button !== undefined
  // Without buttons the card is one column: a second, auto-sized one would take the values beside the title and squeeze it
  return (
    <li data-card={scope.key} className={cn('relative grid min-w-0 items-center gap-x-4 gap-y-1 rounded-lg border border-border bg-surface px-4 py-2.5', buttons ? 'grid-cols-[minmax(0,1fr)_auto]' : 'grid-cols-[minmax(0,1fr)]')}>
      {tone && <ToneEdge view={view} field={tone} record={scope.record} />}
      <div className={cn('flex min-w-0 items-baseline gap-2', buttons && 'col-span-2 sm:col-span-1')}>
        <AppLink to={{ kind: 'record', resource: scope.model.name, key: recordKey(scope.model, scope.record) }} className="line-clamp-2 min-w-0 font-medium [overflow-wrap:anywhere] text-primary-text hover:underline">
          {title}
        </AppLink>
        {time && (
          <div className="ml-auto shrink-0 text-body whitespace-nowrap text-muted-foreground empty:hidden">
            <RelatedField scope={scope} path={time} labelled={false} />
          </div>
        )}
      </div>
      {fields.length > 0 && (
        <div className="flex min-w-0 flex-wrap items-center gap-y-0.5 text-body text-muted-foreground">
          {fields.map((path) => (
            <div key={path} className="flex max-w-full min-w-0 items-center whitespace-nowrap empty:hidden [&>div]:truncate [:not(:empty)~&]:before:mx-2 [:not(:empty)~&]:before:content-['·'_/_'']">
              <RelatedField scope={scope} path={path} labelled={false} />
            </div>
          ))}
        </div>
      )}
      {buttons && (
        <RecordScope value={scope}>
          <div className="col-start-2 flex flex-wrap items-center justify-end gap-2 sm:row-span-2 sm:row-start-1">
            {button && <RowButtonLink button={button} model={scope.model} view={view} record={scope.record} models={resources} />}
            {actions.map((name) => <ActionButton key={name} name={name} about={title} onRun={(label) => onActed?.(label, title)} />)}
          </div>
        </RecordScope>
      )}
    </li>
  )
}

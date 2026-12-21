import type { ReactNode } from 'react'
import type { CardRowProps } from '@protobase/layout'
import type { ResourceModel } from '@protobase/schema'
import { Skeleton } from '../../../primitives/skeleton'
import { ErrorBanner } from '../../error-banner'
import { useAdminMeta } from '../../meta-gate'
import { LayoutListScope } from '../layout-list'
import { usePlanned } from '../plan-reads'
import { useListPage } from '../use-layout-data'
import { propsOf, type BlockProps } from './block-props'
import { CardFrame, Quiet } from './card-frame'
import { RecordsEach } from './record-repeater'
import { useScopeStack } from '../record-scope'
import { useStackConditions } from '../use-conditions'
import { text } from '../messages'

type LoadedProps = Omit<CardRowProps, 'resource' | 'actions' | 'children'> & { model: ResourceModel; at?: string; actions: ReactNode; children: ReactNode[]; className?: string }

// How each layout draws: `row` puts each record in a small card of a row that scrolls sideways, `list` one under
// another as a plain list, its lines parted by rules, which the page scrolls as it does any content
const layouts = {
  row: {
    list: 'relative -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1',
    item: 'flex w-60 shrink-0 snap-start flex-col gap-2 rounded-lg border border-border bg-surface p-3',
    loading: <div className="flex gap-3">{Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-24 w-56" />)}</div>,
  },
  list: {
    list: 'flex flex-col divide-y divide-border',
    item: 'flex flex-col gap-1 py-2 first:pt-0 last:pb-0',
    loading: <div className="flex flex-col gap-2">{Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-8 w-full" />)}</div>,
  },
  // A list whose lines read as one group: parted by space alone, or by a rule above a line where a condition says
  plain: {
    list: 'flex flex-col gap-2',
    item: 'flex flex-col gap-1',
    loading: <div className="flex flex-col gap-2">{Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-8 w-full" />)}</div>,
  },
}

// A list of its records, from the page's planned read or one of its own, drawn as a RecordRepeater draws one, each in a
// small card of the row or a line of the list
const LoadedCardRow = ({ model, at, filter, sort, layout = 'row', rules = true, limit = 12, title, description, empty, actions, children, className }: LoadedProps) => {
  const planned = usePlanned(at)
  const own = useListPage(model, { filter, sort, pageSize: limit, enabled: !planned })
  const page = planned ?? own
  const rows = planned ? planned.rows : (own.data?.items ?? [])
  const look = layouts[layout === 'list' && rules !== true ? 'plain' : layout]
  const ruled = layout === 'list' && typeof rules === 'string' ? rules : undefined
  return (
    <CardFrame title={title} description={description} actions={actions} className={className}>
      {page.isPending ? (
        look.loading
      ) : page.error ? (
        <ErrorBanner title={text('couldNotLoad')} error={page.error} />
      ) : rows.length === 0 ? (
        <Quiet>{empty ?? text('nothingYet')}</Quiet>
      ) : (
        <ul className={look.list}>
          <LayoutListScope value={{ model, items: rows, ...(planned && { planned: true }) }}>
            <RecordsEach
              wrap={(entry, key) => (
                <li key={key} className={look.item}>
                  {entry}
                </li>
              )}
            >
              {ruled !== undefined && <RuleAbove when={ruled} />}
              {children}
            </RecordsEach>
          </LayoutListScope>
        </ul>
      )}
    </CardFrame>
  )
}

// The rule above a line of a list, while the line's condition holds, and never above the first
const RuleAbove = ({ when }: { when: string }) => {
  const stack = useScopeStack()
  const [holds] = useStackConditions([when], stack)
  if (holds !== true || (stack.at(-1)?.row?.index ?? 0) === 0) return null
  return <hr aria-hidden="true" className="border-border" />
}

/** Up to `limit` records side by side, each a small card made from the children, with their own actions, or with `layout="list"` one under another as a plain list. */
export const CardRowBlock = ({ node, at, children, slots }: BlockProps) => {
  const { resource, ...props } = propsOf<CardRowProps>(node)
  const model = useAdminMeta().resources[resource]
  if (!model) return null
  return (
    <LoadedCardRow {...props} model={model} {...(at !== undefined && { at })} actions={slots.actions}>
      {children}
    </LoadedCardRow>
  )
}

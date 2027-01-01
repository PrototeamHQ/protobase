import type { HistoryChange } from '@protobase/client'
import type { HistorySectionModel, ResourceModel, ViewModel } from '@protobase/schema'
import { Button } from '../../primitives/button'
import { Skeleton } from '../../primitives/skeleton'
import { Section } from '../../record-view'
import { ErrorBanner } from '../error-banner'
import { ChangeRow, type ChangeRowProps } from './change-row'
import { describeChange } from './describe-change'
import { text } from './messages'
import { useLinkedChange } from './use-linked-change'
import { useRecordHistory } from './use-record-history'

const Loading = () => <div className="flex flex-col gap-2">{Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-4 w-full" />)}</div>

const Change = ({ change, model, view, ...rest }: { change: HistoryChange; model: ResourceModel; view?: ViewModel } & Pick<ChangeRowProps, 'current' | 'ref'>) => {
  const described = describeChange(change, model, view)
  return <ChangeRow {...described} at={change.at} {...rest} />
}

/** The record's changes, newest first, with who made each and the fields before and after; Show more pages further back. `change` names the one a link opened, shown wherever it is. */
export const HistorySection = ({ item, model, view, recordKey, etag, change: linkedTo }: { item: HistorySectionModel; model: ResourceModel; view?: ViewModel; recordKey: string; etag: string; change?: string }) => {
  const history = useRecordHistory(model.name, recordKey, item.limit ?? 10, etag)
  const { linked, ref } = useLinkedChange(model.name, recordKey, linkedTo, !history.isPending && !history.error)
  const further = linked && !history.items.some((change) => change.id === linked.id)
  return (
    <Section title={item.title}>
      {history.isPending ? (
        <Loading />
      ) : history.error ? (
        <ErrorBanner title={text('couldNotLoad')} error={history.error} />
      ) : history.items.length === 0 && !linked ? (
        <p className="text-muted-foreground">{text('noChanges')}</p>
      ) : (
        <>
          <ol className="divide-y divide-border">
            {further && <Change change={linked} model={model} view={view} current ref={ref} />}
            {history.items.map((change) => <Change key={change.id} change={change} model={model} view={view} {...(change.id === linked?.id && { current: true, ref })} />)}
          </ol>
          {history.hasNextPage && (
            <Button size="sm" className="mt-4" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
              {text('showMore')}
            </Button>
          )}
        </>
      )}
    </Section>
  )
}

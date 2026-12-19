import type { SearchPickerProps } from '@protobase/layout'
import type { AppAddress, ResourceModel } from '@protobase/schema'
import { encodeKey, fillAddress, valueText } from '@protobase/schema/internal'
import { recordKey } from '../../../live/model-helpers'
import { humanize } from '../../../live/naming'
import { Skeleton } from '../../../primitives/skeleton'
import { SearchPicker, type PickerItem } from '../../../search-picker'
import { ErrorBanner } from '../../error-banner'
import { useAdminMeta } from '../../meta-gate'
import { useAppAddress } from '../../use-app-address'
import { text } from '../messages'
import { usePlanned } from '../plan-reads'
import { useScopeStack } from '../record-scope'
import { useListPage } from '../use-layout-data'
import { propsOf, type BlockProps } from './block-props'

type LoadedProps = Omit<SearchPickerProps, 'resource'> & { model: ResourceModel; at?: string }

// A value as the view labels it, such as an enum's
const shownValue = (value: unknown, labels: Readonly<Record<string, string>> | undefined) => (typeof value === 'string' && labels && Object.hasOwn(labels, value) ? labels[value]! : valueText(value))

// Its records from the page's planned read, or a read of its own, each a link to where picking it goes
const LoadedPicker = ({ model, at, filter, sort, limit = 50, label, detail, search, to }: LoadedProps) => {
  const planned = usePlanned(at)
  const own = useListPage(model, { filter, sort, pageSize: limit, enabled: !planned })
  const page = planned ?? own
  const rows = planned ? planned.rows : (own.data?.items ?? [])
  const { go, href } = useAppAddress()
  const view = useAdminMeta().views[model.name]
  const hints = view?.fields
  // The record whose page it is on, which it marks as the one shown
  const page0 = useScopeStack()[0]
  const shown = page0?.root && 'model' in page0 && page0.model.name === model.name ? page0.key : undefined
  if (page.isPending) return <div className="flex flex-col gap-2">{Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-9" />)}</div>
  if (page.error) return <ErrorBanner title={text('couldNotLoad')} error={page.error} />
  const items = rows.map((row): PickerItem => {
    const key = encodeKey(recordKey(model, row))
    const target: AppAddress = to ? fillAddress(to, row) : { kind: 'record', resource: model.name, key }
    const described = detail === undefined ? '' : shownValue(row[detail], hints?.[detail]?.valueLabels)
    return {
      id: key,
      title: shownValue(row[label], hints?.[label]?.valueLabels),
      ...(described !== '' && { description: described }),
      to: { href: href(target), onFollow: () => go(target) },
      ...(shown === key && { current: true }),
    }
  })
  return <SearchPicker groups={[{ title: view?.names?.plural ?? humanize(model.name), items }]} {...(search !== undefined && { label: search })} />
}

/** A searchable list of records to pick one from, each a real link, the record of the page it is on marked. */
export const SearchPickerBlock = ({ node, at }: BlockProps) => {
  const { resource, ...props } = propsOf<SearchPickerProps>(node)
  const model = useAdminMeta().resources[resource]
  if (!model) return null
  return <LoadedPicker {...props} model={model} {...(at !== undefined && { at })} />
}

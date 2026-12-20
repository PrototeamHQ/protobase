import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useReportRead } from '../state/read-states'
import { useLayoutEffect, useMemo } from 'react'
import type { FunctionDataProps } from '@protobase/layout'
import { wholePlaceholder } from '@protobase/schema/internal'
import { useResourceClient } from '../../data/api-provider'
import { Spinner } from '../../primitives/spinner'
import { propsOf, type BlockProps } from '../pages/blocks/block-props'
import { RecordScope, useScopeStack } from '../pages/record-scope'
import { failureErrors } from './form-errors'
import { useFlowForm } from './flow-form'
import { filledValue, useValueScope } from './form-scope'
import { functionReadKey, queryText } from './flow-steps'

/**
 * A `FunctionData` block: reads its function with its query filled where it sits, again whenever a value the query
 * holds changes, such as a `@form` value; an answer to an earlier query that comes in late is dropped. Its answer is the
 * record its children read, and the form's `@data.<name>`; a failed read shows its problem in the form's errors.
 */
export const FunctionDataBlock = ({ node, children, className }: BlockProps) => {
  const { name, function: called, query = {} } = propsOf<FunctionDataProps>(node)
  const form = useFlowForm()
  // The state its query names, such as `{{@theme.dark}}`, which it sends and reads again by when that changes
  const scope = useValueScope(query)
  // The function of the resource the dialog opens on, from the API that serves it
  const resource = useScopeStack().find((frame) => 'model' in frame)?.model.name ?? ''
  const client = useResourceClient(resource)
  const filled = useMemo(() => queryText(Object.fromEntries(Object.entries(query).map(([key, value]) => [key, filledValue(scope, value, wholePlaceholder)]))), [JSON.stringify(query), scope])
  const read = useQuery({ queryKey: functionReadKey(resource, called, filled), queryFn: () => client.invoke<unknown>(called, { query: filled }), placeholderData: keepPreviousData, retry: false })
  const current = read.isPlaceholderData ? undefined : read.data

  const answered = form?.answered
  const readFailed = form?.readFailed
  const reading = form?.reading
  // While it reads, what it shows may answer an earlier query, which the form must not send with the inputs. The form
  // hears it before the dialog paints, its answer before it stops reading, so the button never takes an older answer.
  const busy = read.isFetching || read.isPlaceholderData
  // How it stands, which `@read.<name>` reads
  useReportRead(name, { loading: read.isPending, refreshing: read.isFetching && !read.isPending, failed: read.isError, ...(read.error && { error: read.error instanceof Error ? read.error.message : String(read.error) }), value: current })
  useLayoutEffect(() => {
    if (current !== undefined && !read.error) answered?.(name, current)
  }, [answered, name, current, read.error])
  useLayoutEffect(() => {
    if (read.error) readFailed?.(name, failureErrors(read.error))
  }, [readFailed, name, read.error])
  useLayoutEffect(() => {
    reading?.(name, busy)
  }, [reading, name, busy])
  // A read that no longer draws, such as one a `Show` hides, holds nothing up
  useLayoutEffect(
    () => () => {
      reading?.(name, false)
      readFailed?.(name, [])
    },
    [reading, readFailed, name],
  )

  if (read.data === undefined) return read.isPending ? <Spinner /> : null
  return (
    <div className={className ?? 'flex flex-col gap-3'} aria-busy={read.isFetching}>
      <RecordScope value={{ item: read.data }}>{children}</RecordScope>
    </div>
  )
}


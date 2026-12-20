import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useLayoutEffect, useMemo } from 'react'
import type { FunctionDataProps } from '@protobase/layout'
import { isApiError } from '@protobase/client'
import { wholePlaceholder } from '@protobase/schema/internal'
import { useResourceClient } from '../../data/api-provider'
import { Spinner } from '../../primitives/spinner'
import { propsOf, type BlockProps } from '../pages/blocks/block-props'
import { ErrorBanner } from '../error-banner'
import { text } from '../pages/messages'
import { FunctionsAroundProvider } from '../pages/functions-around'
import { ReadData } from '../pages/read-data'
import { RecordScope, useScopeStack } from '../pages/record-scope'
import { failureErrors } from './form-errors'
import { useFlowForm } from './flow-form'
import { filledValue, useValueScope } from './form-scope'
import { functionReadKey, queryText } from './flow-steps'
import { useFunctionApi } from './function-api'
import { useReportRead } from '../state/read-states'

// What the server said of a failed read, alone: its problem's detail, or the failure's own words
const failureMessage = (error: unknown) => (isApiError(error) ? (error.errors[0]?.message ?? error.message) : error instanceof Error ? error.message : text('couldNotLoad'))

/**
 * A `FunctionData` block: reads its function with its query filled where it sits, again whenever a value the query
 * holds changes, such as a `@form` value; an answer to an earlier query that comes in late is dropped. Its answer is the
 * record its children read, and the form's `@data.<name>`, or outside a form `@data.<name>` of what it holds; a failed
 * read shows its problem in the form's errors, or outside a form in place of what it holds.
 */
export const FunctionDataBlock = ({ node, children, className }: BlockProps) => {
  const { name, function: called, query = {}, failed, failure, loading, loadingClassName, failureClassName } = propsOf<FunctionDataProps>(node)
  const form = useFlowForm()
  // The state its query names, such as `{{@theme.dark}}`, which it sends and reads again by when that changes
  const scope = useValueScope(query)
  // The function of the resource the dialog opens on, from the API that serves it
  const resource = useScopeStack().find((frame) => 'model' in frame)?.model.name ?? ''
  const client = useResourceClient(resource)
  const api = useFunctionApi(resource)
  const filled = useMemo(() => queryText(Object.fromEntries(Object.entries(query).map(([key, value]) => [key, filledValue(scope, value, wholePlaceholder)]))), [JSON.stringify(query), scope])
  const read = useQuery({ queryKey: functionReadKey(api, called, filled), queryFn: () => client.invoke<unknown>(called, { query: filled }), placeholderData: keepPreviousData, retry: false })
  const current = read.isPlaceholderData ? undefined : read.data

  const answered = form?.answered
  const readFailed = form?.readFailed
  const reading = form?.reading
  // While it reads, what it shows may answer an earlier query, which the form must not send with the inputs. The form
  // hears it before the dialog paints, its answer before it stops reading, so the button never takes an older answer.
  const busy = read.isFetching || read.isPlaceholderData
  // How it stands, which `@read.<name>` reads on the page
  useReportRead(name, { loading: read.isPending, refreshing: read.isFetching && !read.isPending, failed: read.isError, ...(read.error && { error: failureMessage(read.error) }), value: current })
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

  // Outside a form, whose errors show it, a failed read says so where its block would draw
  if (read.error && !form && failure === 'line') return <p role="alert" className={failureClassName ?? 'text-body text-danger-text'}>{failureMessage(read.error)}</p>
  if (read.error && !form) return <ErrorBanner title={typeof failed === 'string' ? failed : text('couldNotLoad')} error={read.error} />
  if (read.data === undefined && read.isPending && typeof loading === 'string') return <p role="status" className={loadingClassName ?? 'text-body text-muted-foreground'}>{loading}</p>
  // One that shows nothing while it first reads draws its whole answer at once
  if (read.data === undefined && read.isPending && loading === false) return null
  if (read.data === undefined) return read.isPending ? <Spinner /> : null
  return (
    <div className={className ?? 'flex flex-col gap-3'} aria-busy={read.isFetching}>
      {/* Its children read the answer as their record and as @data.<name>, and act on the record around it */}
      <RecordScope value={{ item: read.data }} keepsRecord>
        <ReadData answers={{ [name]: read.data }}>
          <FunctionsAroundProvider called={called}>{children}</FunctionsAroundProvider>
        </ReadData>
      </RecordScope>
    </div>
  )
}


import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { formChoices, type FormChoice, type FunctionChoices, type ValueScope } from '@protobase/layout'
import { wholePlaceholder } from '@protobase/schema/internal'
import { useResourceClient } from '../../data/api-provider'
import { FieldControlContext } from '../../primitives/field-control'
import { Input } from '../../primitives/input'
import { useScopeStack } from '../pages/record-scope'
import { useFlowForm } from './flow-form'
import { failureErrors } from './form-errors'
import { filledValue } from './form-scope'
import { functionReadKey, queryText } from './flow-steps'
import { useFunctionApi } from './function-api'
import { text } from './messages'

/** How long the person may pause typing before the function is asked again. */
export const searchPauseMs = 300

/**
 * The choices an API function answers for a `Select`, read with its query filled where the input draws, again when a
 * value in it changes; with `search`, a search box too, whose text goes to the function as that parameter once the
 * person pauses typing. An answer to an earlier query that comes in late is dropped, and the input shows the last
 * choices while the next load. A failed read shows its problem in the form's errors, as a function read's does.
 * `undefined` for choices that come from no function.
 */
export const useFunctionChoices = (choices: FunctionChoices | undefined, scope: ValueScope, label: string, given?: string) => {
  const resource = useScopeStack().find((frame) => 'model' in frame)?.model.name ?? ''
  const client = useResourceClient(resource)
  const api = useFunctionApi(resource)
  const form = useFlowForm()
  const [own, setTyped] = useState('')
  // The text a box of the caller's own holds, such as a combobox's, else this hook's own search box's
  const typed = given ?? own
  const [searched, setSearched] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSearched(typed.trim()), searchPauseMs)
    return () => clearTimeout(timer)
  }, [typed])
  const called = choices?.function ?? ''
  const search = choices?.search
  // A search that starts from some characters asks nothing, and offers nothing, until they are typed
  const from = choices?.searchFrom ?? 1
  const waits = search !== undefined && searched.length < from && from > 1
  const query = useMemo(
    () => queryText({ ...Object.fromEntries(Object.entries(choices?.query ?? {}).map(([name, value]) => [name, filledValue(scope, value, wholePlaceholder)])), ...(search !== undefined && searched !== '' && { [search]: searched }) }),
    [JSON.stringify(choices?.query ?? {}), scope, search, searched],
  )
  const read = useQuery({ queryKey: functionReadKey(api, called, query), queryFn: () => client.invoke<unknown>(called, { query }), enabled: choices !== undefined && !waits, placeholderData: keepPreviousData, retry: false })
  // The form holds its problem as a read's, named apart from the dialog's own function reads
  const name = `choices:${called}`
  const readFailed = form?.readFailed
  useLayoutEffect(() => {
    // A box of the caller's own, such as a combobox's, says its refusal itself, under it
    if (choices !== undefined && given === undefined) readFailed?.(name, read.error ? failureErrors(read.error) : [])
  }, [readFailed, name, read.error, choices, given])
  if (choices === undefined) return
  return {
    choices: waits ? [] : formChoices(read.data),
    // Whether it has read its choices at all yet, so a sentence for none waits for the answer, and for enough typed
    pending: waits || read.isPending,
    // Whether its first choices are on their way, which a search that waits for more typed never says
    reading: !waits && read.isPending,
    // Its read's refusal, which a box of the caller's own says under it
    error: read.error ?? undefined,
    // The search box is no control of the field: its label names the choice it narrows
    search:
      search === undefined ? undefined : (
        <FieldControlContext.Provider value={undefined}>
          <Input type="search" aria-label={choices.searchLabel ?? text('searchChoices', { label })} {...(choices.searchPlaceholder !== undefined && { placeholder: choices.searchPlaceholder })} {...(from > 1 && { minLength: from })} value={typed} onChange={(event) => setTyped(event.target.value)} wrapperClassName="mb-2" />
        </FieldControlContext.Provider>
      ),
  }
}

// One page of choices a function answers: a list, the only page, or `{ choices, next_page_token }`, which has more
const pageOf = (answer: unknown): { choices: FormChoice[]; next?: string } => {
  if (Array.isArray(answer)) return { choices: formChoices(answer) }
  const page = typeof answer === 'object' && answer !== null ? (answer as { choices?: unknown; next_page_token?: unknown }) : {}
  const next = typeof page.next_page_token === 'string' && page.next_page_token !== '' ? page.next_page_token : undefined
  return { choices: formChoices(page.choices), ...(next !== undefined && { next }) }
}

/**
 * The boxes an API function answers for a `Checklist`, page by page: read with its query filled where it draws, again
 * when a value in it changes, which starts from the first page; `more` reads the next with `page_token`, while the
 * answer names one. A failed read shows its problem in the form's errors. `undefined` for choices of no function.
 */
export const usePagedFunctionChoices = (choices: Omit<FunctionChoices, 'search' | 'searchFrom' | 'searchLabel' | 'searchPlaceholder'> | undefined, scope: ValueScope) => {
  const resource = useScopeStack().find((frame) => 'model' in frame)?.model.name ?? ''
  const client = useResourceClient(resource)
  const api = useFunctionApi(resource)
  const form = useFlowForm()
  const called = choices?.function ?? ''
  const query = useMemo(() => queryText(Object.fromEntries(Object.entries(choices?.query ?? {}).map(([name, value]) => [name, filledValue(scope, value, wholePlaceholder)]))), [JSON.stringify(choices?.query ?? {}), scope])
  const read = useInfiniteQuery({
    queryKey: [...functionReadKey(api, called, query), 'pages'],
    queryFn: async ({ pageParam }) => pageOf(await client.invoke<unknown>(called, { query: { ...query, ...(pageParam !== undefined && { page_token: pageParam }) } })),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next,
    enabled: choices !== undefined,
    retry: false,
  })
  const name = `choices:${called}`
  const readFailed = form?.readFailed
  useLayoutEffect(() => {
    if (choices !== undefined) readFailed?.(name, read.error ? failureErrors(read.error) : [])
  }, [readFailed, name, read.error, choices])
  if (choices === undefined) return
  return { choices: (read.data?.pages ?? []).flatMap((page) => page.choices), more: read.hasNextPage ? () => void read.fetchNextPage() : undefined, loading: read.isFetching, reading: read.isPending }
}

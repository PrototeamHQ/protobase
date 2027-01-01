import { useQueryClient, type Query } from '@tanstack/react-query'
import { useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { walkTree, type LayoutNode, type RefreshProps } from '@protobase/layout'
import { useLayoutRecord, useScopeStack } from '../record-scope'
import { useStackConditions } from '../use-conditions'
import { FocusRefreshContext } from '../../../data/focus-refresh'
import { readsResource } from '../../../data/query-keys'
import type { MainReads } from '../../record-page-blocks/main-reads'
import { useRecordPageAround } from '../../record-page-blocks/record-page-context'
import { useFunctionsAround } from '../functions-around'
import { propsOf, type BlockProps } from './block-props'
import { useRefreshStatus } from '../refresh-status'
import { useStateStores } from '../../state/state-stores'
import { untilQueries, untilReads } from './until-reads'
import { refreshedFunctions, refreshedResources } from './refreshed-reads'

// Whether the element holds the record page's main column, whose items' reads it then reads again too
const holdsMain = (node: LayoutNode) => {
  let found = false
  walkTree(node, (inner) => {
    if (!inner.custom && inner.type === 'RecordMain') found = true
  })
  return found
}

const none: MainReads = { resources: [], functions: [] }

/** How a `Refresh` with `until` or `times` stands: whether `when` started it, how many reads it made, and how it ended. */
// `before`: how often each read had answered when it started; `fresh`: whether what it holds was read since; `tries`: the reads sent; `lastSent` once the last of `times` went, which ends it as ran out only once it answered
type Run = { started: boolean; before: WeakMap<Query, number>; fresh?: boolean; tries: number; lastSent?: boolean; ended?: 'held' | 'ranOut' }

/**
 * Its children, read again every `every` seconds while `when` holds and the tab is in view: every read of the resources
 * the blocks inside it read, of the functions its function reads call, of the function reads around it, and of the
 * record around it, whose read tells when `when` stops holding; around a record page's `RecordMain`, what its items read
 * too. Nothing is read again while a value `when` reads loads, or once it does not hold, and the record is not while a
 * form on screen holds unsaved changes, which keep the version they were made from, as on a return to the tab. With
 * `until` or `times`, `when` only starts it: it reads again until `until` holds or it read `times` times, and then
 * shows `ranOut` when `until` never held. Only what was read after it started ends it, never an answer the page remembered.
 */
export const RefreshBlock = ({ node, children, slots, className }: BlockProps) => {
  const { every, when, until, times } = propsOf<RefreshProps>(node)
  const stack = useScopeStack()
  const conditions = [...(when === undefined ? [] : [when]), ...(until === undefined ? [] : [until])]
  const held = useStackConditions(conditions, stack)
  const holds = when === undefined ? true : held[0]
  const settled = until === undefined ? false : held[conditions.length - 1]
  const bounded = until !== undefined || times !== undefined
  const [run, setRun] = useState<Run>({ started: false, before: new WeakMap(), tries: 0 })
  const starts = when === undefined || holds === true
  const queryClient = useQueryClient()
  // A bounded one starts once `when` holds, and ends once `until` does. What was read since is told by the answers
  // counted, as one that comes at once can have the time it started at
  useEffect(() => {
    if (bounded && !run.started && starts) setRun({ started: true, before: new WeakMap(queryClient.getQueryCache().getAll().map((query) => [query, query.state.dataUpdateCount])), tries: 0 })
  }, [bounded, run.started, starts, queryClient])
  // The last read may answer after its tries ran out: what it says still ends it as held, never as ran out
  useEffect(() => {
    if (run.started && run.fresh && run.ended !== 'held' && settled === true) setRun((current) => ({ ...current, ended: 'held' }))
  }, [run.started, run.fresh, run.ended, settled])
  const active = bounded ? run.started && run.ended === undefined : starts
  const around = useLayoutRecord()?.model.name
  const page = useRecordPageAround()
  const reads = useFunctionsAround()
  const main = useMemo(() => (page && holdsMain(node) ? page.mainReads : none), [node, page?.mainReads])
  const resources = useMemo(() => [...new Set([...refreshedResources(node), ...main.resources, ...(around === undefined ? [] : [around])])], [node, main, around])
  const functions = useMemo(() => [...new Set([...refreshedFunctions(node), ...main.functions, ...reads.map((read) => read.called)])], [node, main, reads])
  const focusRefresh = useContext(FocusRefreshContext)
  const key = [...resources, '', ...functions].join('\n')
  // What `until` read, all of it answered after it started: another read that fails or is slow holds nothing up
  const waited = until === undefined ? undefined : untilReads(until, stack, reads)
  const latest = useRef(waited)
  latest.current = waited
  const readStates = useStateStores().read
  useEffect(() => {
    if (until === undefined || !run.started || run.fresh) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      if (timer !== undefined || !latest.current) return
      // A record a form holds changes of is not read again, so it is not waited for
      const kept = focusRefresh?.paused() ?? false
      const queries = untilQueries(queryClient.getQueryCache(), latest.current, (name) => readStates?.get([name, 'queryKey']) as readonly unknown[] | undefined)
      if (queries.some((query) => query.state.data !== undefined && query.state.dataUpdateCount === run.before.get(query) && !(kept && query.queryKey[0] === 'record'))) return
      // Once the page drew those answers, as `until` is read from what it drew
      timer = setTimeout(() => setRun((current) => ({ ...current, fresh: true })), 0)
    }
    check()
    const stop = queryClient.getQueryCache().subscribe(check)
    return () => {
      stop()
      clearTimeout(timer)
    }
  }, [until, run.started, run.fresh, run.before, queryClient, readStates, focusRefresh])
  useEffect(() => {
    if (!active || (resources.length === 0 && functions.length === 0)) return
    if (run.lastSent) return
    const read = new Set(resources)
    let tries = run.tries
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      const kept = focusRefresh?.paused() ?? false
      const answered = Promise.all([
        queryClient.invalidateQueries({ predicate: ({ queryKey }) => readsResource(queryKey, read) && !(kept && queryKey[0] === 'record') }),
        queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] === 'function' && functions.includes(queryKey[2] as string) }),
      ])
      if (times === undefined) return
      tries += 1
      if (tries < times) return setRun((current) => ({ ...current, tries }))
      // The last read is sent: it ran out once that read answered without `until` holding, which then ends it as held
      clearInterval(timer)
      setRun((current) => ({ ...current, tries, lastSent: true }))
      // Said once the page drew that answer, which may have made `until` hold
      void answered.then(() => setTimeout(() => setRun((current) => ({ ...current, ended: current.ended ?? 'ranOut' })), 0))
    }, every * 1000)
    return () => clearInterval(timer)
    // The resources are named by their key, so a new list of the same ones keeps the timer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, every, times, focusRefresh, queryClient, key, run.lastSent])
  // A corner notice around it hears how it stands
  const status = useRefreshStatus()
  const id = useId()
  // The read that made `until` hold ends it as held at once, also where its tries ran out with that read
  const ended = run.ended === 'ranOut' && run.fresh && settled === true ? 'held' : run.ended
  const state = !bounded ? undefined : ended ?? (run.started ? 'reading' : undefined)
  useEffect(() => {
    if (!status) return
    status.report(id, state)
    return () => status.report(id, undefined)
  }, [status, id, state])
  const shown = (
    <>
      {children}
      {ended === 'ranOut' && slots.ranOut}
    </>
  )
  return className === undefined ? shown : <div className={className}>{shown}</div>
}

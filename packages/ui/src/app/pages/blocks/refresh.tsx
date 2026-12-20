import { useQueryClient } from '@tanstack/react-query'
import { useContext, useEffect, useMemo } from 'react'
import { walkTree, type LayoutNode, type RefreshProps } from '@protobase/layout'
import { useLayoutRecord, useScopeStack } from '../record-scope'
import { useStackConditions } from '../use-conditions'
import { FocusRefreshContext } from '../../../data/focus-refresh'
import { readsResource } from '../../../data/query-keys'
import type { MainReads } from '../../record-page-blocks/main-reads'
import { useRecordPageAround } from '../../record-page-blocks/record-page-context'
import { propsOf, type BlockProps } from './block-props'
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

/**
 * Its children, read again every `every` seconds while `when` holds and the tab is in view: every read of the resources
 * the blocks inside it read, of the functions its function reads call, and of the record around it, whose read tells
 * when `when` stops holding; around a record page's `RecordMain`, what its items read too. Nothing is read again while
 * a value `when` reads loads, or once it does not hold, and the record is not while a form on screen holds unsaved
 * changes, which keep the version they were made from, as on a return to the tab.
 */
export const RefreshBlock = ({ node, children, className }: BlockProps) => {
  const { every, when } = propsOf<RefreshProps>(node)
  const [holds] = useStackConditions(when === undefined ? [] : [when], useScopeStack())
  const active = when === undefined || holds === true
  const around = useLayoutRecord()?.model.name
  const page = useRecordPageAround()
  const main = useMemo(() => (page && holdsMain(node) ? page.mainReads : none), [node, page?.mainReads])
  const resources = useMemo(() => [...new Set([...refreshedResources(node), ...main.resources, ...(around === undefined ? [] : [around])])], [node, main, around])
  const functions = useMemo(() => [...new Set([...refreshedFunctions(node), ...main.functions])], [node, main])
  const queryClient = useQueryClient()
  const focusRefresh = useContext(FocusRefreshContext)
  const key = [...resources, '', ...functions].join('\n')
  useEffect(() => {
    if (!active || (resources.length === 0 && functions.length === 0)) return
    const read = new Set(resources)
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      const kept = focusRefresh?.paused() ?? false
      void queryClient.invalidateQueries({ predicate: ({ queryKey }) => readsResource(queryKey, read) && !(kept && queryKey[0] === 'record') })
      void queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] === 'function' && functions.includes(queryKey[2] as string) })
    }, every * 1000)
    return () => clearInterval(timer)
    // The resources are named by their key, so a new list of the same ones keeps the timer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, every, focusRefresh, queryClient, key])
  return className === undefined ? <>{children}</> : <div className={className}>{children}</div>
}
